/**
 * Service Météo-France DPBRA (Données Publiques Bulletin du Risque d'Avalanche)
 * Gestion des requêtes API, analyse du XML BERA, gestion du cache quotidien
 * et synchronisation automatique à 16h05.
 */

// Échelle européenne officielle des risques d'avalanche (1 à 5)
export const AVALANCHE_RISK = {
  1: { level: 1, label: 'Faible', color: '#22c55e', bg: 'rgba(34, 197, 94, 0.15)', text: 'text-emerald-400', desc: 'Manteau neigeux généralement bien stabilisé dans la plupart des pentes.' },
  2: { level: 2, label: 'Limité', color: '#eab308', bg: 'rgba(234, 179, 8, 0.15)', text: 'text-yellow-400', desc: 'Déclenchements possibles surtout par forte surcharge dans quelques pentes raides.' },
  3: { level: 3, label: 'Marqué', color: '#f97316', bg: 'rgba(249, 115, 22, 0.15)', text: 'text-orange-400', desc: 'Déclenchements possibles par faible surcharge dans de nombreuses pentes raides. Départs spontanés possibles.' },
  4: { level: 4, label: 'Fort', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)', text: 'text-red-400', desc: 'Déclenchements probables par faible surcharge dans la plupart des pentes raides. Nombreuses coulées spontanées.' },
  5: { level: 5, label: 'Très Fort', color: '#991b1b', bg: 'rgba(153, 27, 27, 0.25)', text: 'text-red-600', desc: 'Instabilité généralisée du manteau neigeux. Multiples départs spontanés de très grande ampleur.' },
}

// Situations Avalancheuses Typiques (SAT) officielles
export const AVALANCHE_SITUATIONS = {
  1: { id: 1, label: 'Neige fraîche', icon: '❄️', desc: 'Nouvelle couche de neige sans cohésion avec l\'ancienne.' },
  2: { id: 2, label: 'Neige ventée', icon: '💨', desc: 'Plaques et accumulations formées sous l\'effet du vent.' },
  3: { id: 3, label: 'Couche fragile persistante', icon: '⚠️', desc: 'Sous-couche instable durablement piégée dans le manteau.' },
  4: { id: 4, label: 'Neige humide', icon: '💧', desc: 'Humidification en profondeur sous l\'effet du redoux ou de la pluie.' },
  5: { id: 5, label: 'Neige glissante', icon: '⛷️', desc: 'Glissement de l\'ensemble du manteau sur sol herbeux ou rocheux lisse.' },
  6: { id: 6, label: 'Pas de situation prédominante', icon: '🏔️', desc: 'Conditions régulières sans danger typique prédominant.' },
}

// Les bulletins passent par la fonction serveur /api/bra (api/bra.js) :
// la clé Météo-France reste côté serveur et n'apparaît jamais dans le bundle public.
const BRA_ENDPOINT = '/api/bra'
const OFFLINE_MESSAGE = 'Impossible de joindre le service des bulletins d’avalanche. Vérifiez votre connexion.'

/**
 * URL du bulletin officiel d'un massif via le proxy du site.
 * @param {number} massifId
 * @param {'pdf'|'xml'} format
 */
export function getBraUrl(massifId, format = 'pdf') {
  return `${BRA_ENDPOINT}?massif=${encodeURIComponent(massifId)}&format=${format}`
}

/** Hors saison, Météo-France renvoie un petit XML <message> au lieu du bulletin. */
function extractMessageXml(xmlString) {
  if (!xmlString || !/<message[\s>]/i.test(xmlString)) return null
  try {
    const doc = new DOMParser().parseFromString(xmlString, 'text/xml')
    return doc.querySelector('message')?.textContent?.trim() || null
  } catch {
    return null
  }
}

async function readApiError(res) {
  try {
    const data = await res.json()
    return data?.error || null
  } catch {
    return null
  }
}

/** Décode le XML selon l'encodage annoncé dans sa déclaration (UTF-8 ou ISO-8859-1). */
function decodeXml(buffer) {
  const head = new TextDecoder('ascii').decode(buffer.slice(0, 120))
  const declared = head.match(/encoding=["']([\w-]+)["']/i)?.[1]
  try {
    return new TextDecoder(declared || 'utf-8').decode(buffer)
  } catch {
    return new TextDecoder('utf-8').decode(buffer)
  }
}

async function fetchWithTimeout(url, ms) {
  const ctrl = new AbortController()
  const timeoutId = setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetch(url, { signal: ctrl.signal })
  } finally {
    clearTimeout(timeoutId)
  }
}

/**
 * Calcule si les données en cache sont périmées par rapport à la diffusion quotidienne de 16h05.
 * Météo-France publie le BERA quotidien chaque jour vers 16h00-16h05.
 *
 * @param {string|number|Date} cachedTimestamp
 * @returns {boolean} true si le cache doit être renouvelé
 */
export function isCacheStale1605(cachedTimestamp) {
  if (!cachedTimestamp) return true
  const now = new Date()
  const cached = new Date(cachedTimestamp)

  // Aujourd'hui à 16h05:00
  const today1605 = new Date(now)
  today1605.setHours(16, 5, 0, 0)

  // 1. Si nous sommes aujourd'hui après 16h05, et que les données ont été mises en cache avant 16h05 aujourd'hui -> Périmé !
  if (now >= today1605 && cached < today1605) {
    return true
  }

  // 2. Si les données datent de plus de 24 heures -> Périmé !
  if (now.getTime() - cached.getTime() > 24 * 60 * 60 * 1000) {
    return true
  }

  return false
}

/**
 * Calcule le nombre de millisecondes jusqu'au prochain 16h05.
 */
export function getMsUntilNext1605() {
  const now = new Date()
  const target = new Date(now)
  target.setHours(16, 5, 5, 0) // 16h05 et 5 secondes de marge
  if (now >= target) {
    target.setDate(target.getDate() + 1)
  }
  return target.getTime() - now.getTime()
}

/**
 * Programme un timer et écoute la réactivation d'onglet pour déclencher
 * automatiquement la mise à jour à 16h05.
 */
export function register1605Scheduler(onRefresh) {
  let timerId = null

  function schedule() {
    if (timerId) clearTimeout(timerId)
    const delay = getMsUntilNext1605()
    timerId = setTimeout(() => {
      console.log('⏰ 16h05 atteint ! Déclenchement de la mise à jour automatique des bulletins d\'avalanche...')
      onRefresh()
      schedule()
    }, delay)
  }

  // Vérifier également au retour sur l'onglet si 16h05 est passé pendant que la fenêtre était masquée
  function handleVisibilityChange() {
    if (document.visibilityState === 'visible') {
      const lastCheck = localStorage.getItem('bra_last_1605_check')
      if (isCacheStale1605(lastCheck)) {
        localStorage.setItem('bra_last_1605_check', new Date().toISOString())
        onRefresh()
      }
    }
  }

  schedule()
  document.addEventListener('visibilitychange', handleVisibilityChange)

  return () => {
    if (timerId) clearTimeout(timerId)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
}

/**
 * Parseur XML pour le format standard Météo-France BULLETINS_NEIGE_AVALANCHE.
 */
export function parseBulletinXml(xmlString) {
  const parser = new DOMParser()
  const doc = parser.parseFromString(xmlString, 'text/xml')

  const root = doc.querySelector('BULLETINS_NEIGE_AVALANCHE')
  if (!root) {
    throw new Error('Format XML BERA Météo-France non reconnu')
  }

  const getAttr = (el, attr, def = '') => el?.getAttribute(attr) || def
  const getText = (el, def = '') => el?.textContent?.trim() || def

  const cartouche = doc.querySelector('CARTOUCHERISQUE')
  const risqueEl = cartouche?.querySelector('RISQUE')
  const penteEl = cartouche?.querySelector('PENTE')

  const risqueMax = parseInt(getAttr(risqueEl, 'RISQUEMAXI', '2'), 10) || 2
  const risque1 = parseInt(getAttr(risqueEl, 'RISQUE1', String(risqueMax)), 10) || risqueMax
  const risque2 = parseInt(getAttr(risqueEl, 'RISQUE2'), 10) || null
  const altitudeLimite = getAttr(risqueEl, 'ALTITUDE') || null
  const commentaireRisque = getAttr(risqueEl, 'COMMENTAIRE') || ''
  const risqueMaxJ2 = parseInt(getAttr(risqueEl, 'RISQUEMAXIJ2'), 10) || null

  // Pentes dangereuses (orientations)
  const pentes = {
    N: getAttr(penteEl, 'N') === 'true',
    NE: getAttr(penteEl, 'NE') === 'true',
    E: getAttr(penteEl, 'E') === 'true',
    SE: getAttr(penteEl, 'SE') === 'true',
    S: getAttr(penteEl, 'S') === 'true',
    SW: getAttr(penteEl, 'SW') === 'true',
    W: getAttr(penteEl, 'W') === 'true',
    NW: getAttr(penteEl, 'NW') === 'true',
  }

  // Dangers accidentels & naturels
  const accidentel = getText(cartouche?.querySelector('ACCIDENTEL'))
  const naturel = getText(cartouche?.querySelector('NATUREL'))
  const resume = getText(cartouche?.querySelector('RESUME'))
  const risqueJ2 = getText(cartouche?.querySelector('RisqueJ2'))
  const commentaireRisqueJ2 = getText(cartouche?.querySelector('CommentaireRisqueJ2'))

  // Stabilité & Situations Typiques (SAT)
  const stabiliteEl = doc.querySelector('STABILITE')
  const satEl = stabiliteEl?.querySelector('SitAvalTyp')
  const satList = []
  if (satEl) {
    const sat1 = getAttr(satEl, 'SAT1')
    const sat2 = getAttr(satEl, 'SAT2')
    if (sat1 && AVALANCHE_SITUATIONS[sat1]) satList.push(AVALANCHE_SITUATIONS[sat1])
    if (sat2 && AVALANCHE_SITUATIONS[sat2] && sat2 !== sat1) satList.push(AVALANCHE_SITUATIONS[sat2])
  }

  const titreStabilite = getText(stabiliteEl?.querySelector('TITRE'))
  const texteStabilite = getText(stabiliteEl?.querySelector('TEXTE')) || getText(stabiliteEl?.querySelector('TEXTESANSTITRE'))

  // Qualité de la neige
  const qualiteEl = doc.querySelector('QUALITE')
  const texteQualite = getText(qualiteEl?.querySelector('TEXTE'))

  // Enneigement
  const enneigementEl = doc.querySelector('ENNEIGEMENT')
  const limiteSud = parseInt(getAttr(enneigementEl, 'LimiteSud'), 10) || null
  const limiteNord = parseInt(getAttr(enneigementEl, 'LimiteNord'), 10) || null
  const niveaux = []
  enneigementEl?.querySelectorAll('NIVEAU').forEach((n) => {
    niveaux.push({
      altitude: parseInt(getAttr(n, 'ALTI'), 10),
      nord: parseInt(getAttr(n, 'N'), 10),
      sud: parseInt(getAttr(n, 'S'), 10),
    })
  })

  // Neige fraîche
  const neigeFraicheEl = doc.querySelector('NEIGEFRAICHE')
  const altitudeRefNeige = parseInt(getAttr(neigeFraicheEl, 'ALTITUDESS'), 10) || 1800
  const chutes24h = []
  neigeFraicheEl?.querySelectorAll('NEIGE24H').forEach((nf) => {
    chutes24h.push({
      date: getAttr(nf, 'DATE'),
      min: parseInt(getAttr(nf, 'SS24Min'), 10) || 0,
      max: parseInt(getAttr(nf, 'SS24Max'), 10) || 0,
    })
  })

  // Météo montagne
  const meteoEl = doc.querySelector('METEO')
  const altitudeVent1 = parseInt(getAttr(meteoEl, 'ALTITUDEVENT1'), 10) || 2000
  const altitudeVent2 = parseInt(getAttr(meteoEl, 'ALTITUDEVENT2'), 10) || 3000
  const commentaireMeteo = getText(meteoEl?.querySelector('COMMENTAIRE'))
  const echeances = []
  meteoEl?.querySelectorAll('ECHEANCE').forEach((e) => {
    echeances.push({
      date: getAttr(e, 'DATE'),
      ventForce1: parseInt(getAttr(e, 'FF1'), 10) || null,
      ventDir1: getAttr(e, 'DD1') || null,
      ventForce2: parseInt(getAttr(e, 'FF2'), 10) || null,
      ventDir2: getAttr(e, 'DD2') || null,
      iso0: parseInt(getAttr(e, 'ISO0'), 10) || null,
      pluieNeige: parseInt(getAttr(e, 'PLUIENEIGE'), 10) || null,
      tempsSensible: parseInt(getAttr(e, 'TEMPSSENSIBLE'), 10) || null,
    })
  })

  return {
    massifId: parseInt(getAttr(root, 'ID'), 10),
    massifNom: getAttr(root, 'MASSIF'),
    dateBulletin: getAttr(root, 'DATEBULLETIN'),
    dateEcheance: getAttr(root, 'DATEECHEANCE'),
    dateValidite: getAttr(root, 'DATEVALIDITE'),
    dateDiffusion: getAttr(root, 'DATEDIFFUSION'),
    amendement: getAttr(root, 'AMENDEMENT') === 'true',
    risque: {
      max: risqueMax,
      risque1,
      risque2,
      altitudeLimite,
      commentaire: commentaireRisque,
      risqueMaxJ2,
      risqueJ2,
      commentaireRisqueJ2,
      accidentel,
      naturel,
      resume,
    },
    pentes,
    stabilite: {
      titre: titreStabilite,
      texte: texteStabilite,
      sat: satList,
    },
    qualite: {
      texte: texteQualite,
    },
    enneigement: {
      limiteNord,
      limiteSud,
      niveaux,
    },
    neigeFraiche: {
      altitudeRef: altitudeRefNeige,
      chutes24h,
    },
    meteo: {
      altitudeVent1,
      altitudeVent2,
      commentaire: commentaireMeteo,
      echeances,
    },
  }
}

/**
 * Récupère le bulletin pour un massif donné.
 * Gère le cache local et l'invalidation automatique à 16h05. Aucun bulletin n'est inventé :
 * si Météo-France ne renvoie rien (hors saison, clé, réseau), `bulletin` vaut null et `notice` explique pourquoi.
 *
 * @param {number} massifId - Identifiant numérique Météo-France (1 à 23 pour les Alpes)
 * @param {string} massifNom - Nom usuel du massif
 * @param {boolean} forceRefresh - Forcer le rechargement réseau
 * @returns {Promise<{ bulletin: Object|null, isLive: boolean, isCached: boolean, cachedAt?: string, notice?: string }>}
 */
export async function fetchAvalancheBulletin(massifId, _massifNom, forceRefresh = false) {
  const cacheKey = `bra_cache_${massifId}`

  // 1. Vérification du cache localStorage (uniquement de vrais bulletins Météo-France)
  if (!forceRefresh) {
    try {
      const raw = localStorage.getItem(cacheKey)
      if (raw) {
        const cached = JSON.parse(raw)
        if (cached?.isLive && !cached.data?.isReferenceDemo && !isCacheStale1605(cached.cachedAt)) {
          return {
            bulletin: cached.data,
            isLive: cached.isLive,
            isCached: true,
            cachedAt: cached.cachedAt,
          }
        }
      }
    } catch {
      // Ignorer erreur de lecture cache
    }
  }

  let res
  try {
    res = await fetchWithTimeout(getBraUrl(massifId, 'xml'), 15000)
  } catch {
    return { bulletin: null, isLive: false, isCached: false, notice: OFFLINE_MESSAGE }
  }

  if (!res.ok) {
    return {
      bulletin: null,
      isLive: false,
      isCached: false,
      notice: (await readApiError(res)) || `Bulletin indisponible (erreur ${res.status}).`,
    }
  }

  const xmlText = decodeXml(await res.arrayBuffer())
  const offSeason = extractMessageXml(xmlText)
  if (offSeason) {
    return { bulletin: null, isLive: false, isCached: false, notice: offSeason }
  }

  let parsed
  try {
    parsed = parseBulletinXml(xmlText)
  } catch (err) {
    return { bulletin: null, isLive: false, isCached: false, notice: err.message }
  }

  const cachedPayload = { data: parsed, isLive: true, cachedAt: new Date().toISOString() }
  try {
    localStorage.setItem(cacheKey, JSON.stringify(cachedPayload))
  } catch {
    // Stockage saturé ou indisponible
  }

  return { bulletin: parsed, isLive: true, isCached: false, cachedAt: cachedPayload.cachedAt }
}

// Cache mémoire des blobs PDF avec horodatage
const pdfBlobCache = new Map()

/**
 * Télécharge le bulletin officiel Météo-France au format PDF (Blob).
 * Gère le cache et la vérification de fraîcheur 16h05. Lève une erreur explicite
 * (hors saison, clé, réseau) plutôt que d'afficher un autre bulletin.
 *
 * @param {number} massifId - Identifiant Météo-France du massif (1 à 23 pour les Alpes)
 * @param {boolean} forceRefresh - Forcer le re-téléchargement
 * @returns {Promise<{ blob: Blob, timestamp: number }>}
 */
export async function fetchAvalanchePdfBlob(massifId, forceRefresh = false) {
  if (!forceRefresh && pdfBlobCache.has(massifId)) {
    const cached = pdfBlobCache.get(massifId)
    if (!isCacheStale1605(cached.timestamp)) {
      return cached
    }
  }

  let res
  try {
    res = await fetchWithTimeout(getBraUrl(massifId, 'pdf'), 20000)
  } catch {
    throw new Error(OFFLINE_MESSAGE)
  }

  if (!res.ok) {
    throw new Error((await readApiError(res)) || `Bulletin indisponible (erreur ${res.status}).`)
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase()
  if (!contentType.includes('pdf')) {
    const message = extractMessageXml(decodeXml(await res.arrayBuffer()))
    throw new Error(message || 'Météo-France n’a pas fourni de bulletin PDF pour ce massif.')
  }

  const rawBlob = await res.blob()
  const payload = { blob: new Blob([rawBlob], { type: 'application/pdf' }), timestamp: Date.now() }
  pdfBlobCache.set(massifId, payload)
  return payload
}
