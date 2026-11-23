// Vercel Serverless Function & Vite Dev Handler: /api/bra
// Proxy des Bulletins d'Estimation du Risque d'Avalanche (API Météo-France DPBRA).
// - La clé reste côté serveur (variable d'environnement, jamais dans le bundle public)
// - Cache mémoire + cache CDN court pour ménager le quota Météo-France
//
// GET /api/bra?massif=3&format=pdf|xml

export const maxDuration = 15

const DPBRA_BASE_URL = 'https://public-api.meteofrance.fr/public/DPBRA/v1'

const cache = new Map()
const CACHE_TTL_MS = 15 * 60 * 1000 // 15 minutes
const MAX_CACHE_SIZE = 60

const FORMATS = {
  pdf: 'application/pdf',
  xml: 'application/xml; charset=utf-8',
}

function getToken() {
  // Une seule clé peut couvrir AROME-PI et DPBRA si l'application Météo-France est abonnée aux deux.
  return (process.env.METEOFRANCE_BRA_TOKEN || process.env.METEOFRANCE_AROME_TOKEN || '').trim()
}

function isAllowedOrigin(req) {
  const origin = req.headers?.origin || req.headers?.referer
  if (!origin) return true // Requêtes directes ou PWA
  try {
    const host = new URL(origin).hostname.toLowerCase()
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.vercel.app') ||
      host === 'refugesdesalpes.fr' ||
      host.endsWith('.refugesdesalpes.fr')
    ) {
      return true
    }
    const reqHost = (req.headers?.host || '').split(':')[0].toLowerCase()
    return Boolean(reqHost && host === reqHost)
  } catch {
    return false
  }
}

function sendError(res, status, code, message) {
  res.setHeader('Cache-Control', 'no-store')
  return res.status(status).json({ code, error: message })
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendError(res, 405, 'method', 'Méthode non autorisée (GET uniquement)')
  }
  if (!isAllowedOrigin(req)) {
    return sendError(res, 403, 'origin', 'Accès interdit : origine non autorisée')
  }

  const query = req.query || {}
  const massifId = Number.parseInt(query.massif, 10)
  if (!Number.isInteger(massifId) || massifId < 1 || massifId > 99) {
    return sendError(res, 400, 'massif', 'Paramètre massif invalide')
  }
  const format = query.format === 'xml' ? 'xml' : 'pdf'

  const token = getToken()
  if (!token) {
    return sendError(res, 503, 'no_key', 'Bulletins d’avalanche indisponibles : clé Météo-France non configurée sur le serveur.')
  }

  const cacheKey = `${massifId}|${format}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.timestamp < CACHE_TTL_MS) {
    res.setHeader('Content-Type', hit.contentType)
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600')
    res.setHeader('X-Cache', 'HIT')
    return res.status(200).send(hit.buffer)
  }

  let mfRes
  try {
    mfRes = await fetch(`${DPBRA_BASE_URL}/massif/BRA?id-massif=${massifId}&format=${format}`, {
      headers: { apikey: token, Accept: `${FORMATS[format]}, */*` },
      signal: AbortSignal.timeout(12000),
    })
  } catch (err) {
    return sendError(res, 502, 'network', `Météo-France injoignable (${err.message})`)
  }

  if (mfRes.status === 401 || mfRes.status === 403) {
    return sendError(
      res,
      502,
      'mf_auth',
      'La clé Météo-France du site n’est pas autorisée pour les bulletins d’avalanche (API DPBRA).',
    )
  }
  if (mfRes.status === 404) {
    return sendError(res, 404, 'no_bulletin', 'Aucun bulletin diffusé actuellement pour ce massif.')
  }
  if (mfRes.status === 429) {
    return sendError(res, 503, 'quota', 'Quota Météo-France atteint, réessayez dans une minute.')
  }
  if (!mfRes.ok) {
    return sendError(res, 502, 'mf_error', `Erreur Météo-France (HTTP ${mfRes.status})`)
  }

  const buffer = Buffer.from(await mfRes.arrayBuffer())
  const upstreamType = (mfRes.headers.get('content-type') || '').toLowerCase()
  // Hors saison, Météo-France répond 200 avec un petit XML <message> au lieu du bulletin.
  const contentType = upstreamType.includes('pdf') ? FORMATS.pdf : upstreamType.includes('xml') ? FORMATS.xml : upstreamType || FORMATS[format]

  if (cache.size >= MAX_CACHE_SIZE) {
    cache.delete(cache.keys().next().value)
  }
  cache.set(cacheKey, { buffer, contentType, timestamp: Date.now() })

  res.setHeader('Content-Type', contentType)
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600')
  res.setHeader('X-Cache', 'MISS')
  return res.status(200).send(buffer)
}
