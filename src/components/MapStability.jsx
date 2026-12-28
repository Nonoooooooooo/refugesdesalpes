import { useEffect } from 'react'
import L from 'leaflet'
import { useMap } from 'react-leaflet'

const MAX_RETRIES = 3

/**
 * Évite les zones vides sur la carte au lancement, surtout sur iPhone :
 * - Leaflet ne se redimensionne qu'à l'événement `resize` de la fenêtre, or iOS peut corriger la hauteur
 *   de la page juste après l'ouverture sans l'émettre : on suit donc la taille réelle du conteneur ;
 * - Leaflet ne redemande jamais une tuile en échec : on la relance quelques fois, puis au retour du réseau.
 */
export default function MapStability() {
  const map = useMap()

  useEffect(() => {
    let frame = 0
    const refreshSize = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => map.invalidateSize({ pan: false }))
    }
    const observer = new ResizeObserver(refreshSize)
    observer.observe(map.getContainer())
    window.addEventListener('pageshow', refreshSize)

    const attempts = new WeakMap()
    const failed = new Set()
    const timers = new Set()

    const reload = (tile) => {
      failed.delete(tile)
      // Une tuile retirée de la carte entre-temps n'a plus besoin d'être chargée
      if (tile.isConnected) tile.src = tile.getAttribute('src')
    }
    const onTileError = ({ tile }) => {
      const count = attempts.get(tile) || 0
      failed.add(tile)
      if (count >= MAX_RETRIES) return
      attempts.set(tile, count + 1)
      const timer = setTimeout(() => {
        timers.delete(timer)
        reload(tile)
      }, 800 * 2 ** count)
      timers.add(timer)
    }
    const onTileGone = ({ tile }) => failed.delete(tile)
    const retryFailed = () => {
      for (const tile of [...failed]) {
        attempts.delete(tile)
        reload(tile)
      }
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      refreshSize()
      retryFailed()
    }

    // Les couches WMS (radar météo) gèrent leurs propres rechargements
    const isBaseTiles = (layer) => layer instanceof L.TileLayer && !(layer instanceof L.TileLayer.WMS)
    const watch = (layer) => {
      if (!isBaseTiles(layer)) return
      layer.on('tileerror', onTileError)
      layer.on('tileload tileunload', onTileGone)
    }
    const unwatch = (layer) => {
      if (!isBaseTiles(layer)) return
      layer.off('tileerror', onTileError)
      layer.off('tileload tileunload', onTileGone)
    }
    const onLayerAdd = (e) => watch(e.layer)
    const onLayerRemove = (e) => unwatch(e.layer)
    map.eachLayer(watch)
    map.on('layeradd', onLayerAdd)
    map.on('layerremove', onLayerRemove)
    window.addEventListener('online', retryFailed)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      timers.forEach(clearTimeout)
      map.eachLayer(unwatch)
      map.off('layeradd', onLayerAdd)
      map.off('layerremove', onLayerRemove)
      window.removeEventListener('pageshow', refreshSize)
      window.removeEventListener('online', retryFailed)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [map])

  return null
}
