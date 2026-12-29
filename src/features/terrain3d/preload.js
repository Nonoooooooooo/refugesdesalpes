// Préchargement de la vue 3D (~430 Ko compressés), sans jamais l'imposer à l'ouverture de la carte 2D.
// Ce fichier est dans le bundle principal : il ne doit pas importer MapLibre de façon statique.

const TILE_ORIGINS = ['https://tiles.mapterhorn.com', 'https://tile.openstreetmap.org']

export const loadTerrain3D = () => import('./Terrain3DModal.jsx')

let started = false

/** Au premier signe d'intention (survol, doigt posé, focus) ou quand la fiche a fini de charger. */
export function preloadTerrain3D() {
  if (started) return
  started = true
  Promise.all([loadTerrain3D(), import('./maplibre.js')])
    .then(([, { warmWorker }]) => warmWorker())
    .catch(() => {
      // Réseau coupé : on pourra réessayer au prochain signe d'intention
      started = false
    })
}

/** Ouvre d'avance les connexions aux serveurs de tuiles (à appeler juste avant l'ouverture). */
export function preconnectTiles() {
  for (const origin of TILE_ORIGINS) {
    if (document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) continue
    const link = document.createElement('link')
    link.rel = 'preconnect'
    link.href = origin
    link.crossOrigin = 'anonymous'
    document.head.appendChild(link)
  }
}

/** Planifie le préchargement quand le navigateur est au repos ; ne fait rien en connexion lente ou économe. */
export function schedulePreloadTerrain3D() {
  const connection = navigator.connection
  if (connection?.saveData || /(^|-)(2g|3g)$/.test(connection?.effectiveType || '')) return () => {}
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(preloadTerrain3D, { timeout: 4000 })
    return () => window.cancelIdleCallback(id)
  }
  // Safari n'a pas requestIdleCallback
  const id = setTimeout(preloadTerrain3D, 1200)
  return () => clearTimeout(id)
}
