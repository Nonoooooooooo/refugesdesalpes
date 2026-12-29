// Imports nommés : l'objet complet ajouterait ~30 Ko inutilisés
import { Map, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

// Configuration obligatoire pour Vite : injecter l'URL du Web Worker MapLibre
setWorkerUrl(workerUrl)

/** Place le script du worker dans le cache du navigateur : sinon il n'est demandé qu'à la création de la carte. */
export function warmWorker() {
  fetch(workerUrl, { priority: 'low' }).catch(() => {})
}

export { Map, Marker, NavigationControl }
