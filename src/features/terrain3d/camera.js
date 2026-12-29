// Caméra « à hauteur d'homme » de la vue POV.
// `easeTo` et `flyTo` de MapLibre ignorent l'altitude demandée (seul `jumpTo` la respecte) : la vue se retrouvait
// des dizaines, voire plus de 1 000 m, au-dessus du refuge. On anime donc la caméra image par image.

const EARTH_CIRCUMFERENCE = 40075016.686
const METERS_PER_LAT_DEGREE = 110540
const METERS_PER_LNG_DEGREE = 111320

// Distance du point visé, selon la hauteur des yeux au-dessus du sol. MapLibre n'affiche rien à moins de ~3 % de
// cette distance : trop loin, elle troue le sol devant les pieds quand on regarde vers le bas.
const MAX_TARGET_DISTANCE = 300
export const targetDistance = (height) => Math.min(MAX_TARGET_DISTANCE, height * 15)

const rad = (deg) => (deg * Math.PI) / 180
const mix = (from, to, k) => from + (to - from) * k
const easeInOut = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2)

/** Point situé à `meters` mètres dans la direction `bearing`. */
function moveBy(lng, lat, bearing, meters) {
  return [
    lng + (meters * Math.sin(rad(bearing))) / (METERS_PER_LNG_DEGREE * Math.cos(rad(lat))),
    lat + (meters * Math.cos(rad(bearing))) / METERS_PER_LAT_DEGREE,
  ]
}

/** Position, altitude (m affichés, relief compris), orientation et distance du point visé actuelles de la caméra. */
export function readCamera(map) {
  const center = map.getCenter()
  const pitch = map.getPitch()
  const bearing = map.getBearing()
  const fov = map.getVerticalFieldOfView()
  const distancePx = map.getContainer().clientHeight / 2 / Math.tan(rad(fov / 2))
  const metersPerPx = (EARTH_CIRCUMFERENCE * Math.cos(rad(center.lat))) / (512 * 2 ** map.getZoom())
  const distance = distancePx * metersPerPx
  const [lng, lat] = moveBy(center.lng, center.lat, bearing + 180, distance * Math.sin(rad(pitch)))
  return { lng, lat, alt: map.getCenterElevation() + distance * Math.cos(rad(pitch)), bearing, pitch, fov, distance }
}

/** Place la caméra immédiatement. */
export function placeCamera(map, { lng, lat, alt, bearing, pitch, fov, distance }) {
  if (fov != null && fov !== map.getVerticalFieldOfView()) map.setVerticalFieldOfView(fov)
  const target = moveBy(lng, lat, bearing, distance)
  const targetAlt = alt - distance / Math.tan(rad(pitch))
  map.jumpTo(map.calculateCameraOptionsFromTo([lng, lat], alt, target, targetAlt))
}

/** Anime la caméra jusqu'à `to`, puis appelle `onEnd` ; renvoie une fonction qui interrompt l'animation. */
export function animateCamera(map, to, duration, onEnd) {
  const from = readCamera(map)
  const turn = ((((to.bearing - from.bearing) % 360) + 540) % 360) - 180
  const start = performance.now()
  let frame = 0
  const step = (now) => {
    const k = easeInOut(Math.min(1, Math.max(0, (now - start) / duration)))
    placeCamera(map, {
      lng: mix(from.lng, to.lng, k),
      lat: mix(from.lat, to.lat, k),
      // La descente vient après l'approche, pour passer au-dessus des crêtes intermédiaires
      alt: mix(from.alt, to.alt, to.alt < from.alt ? k * k : k),
      bearing: from.bearing + turn * k,
      pitch: mix(from.pitch, to.pitch, k),
      fov: mix(from.fov, to.fov ?? from.fov, k),
      distance: mix(Math.min(MAX_TARGET_DISTANCE, from.distance), to.distance, k),
    })
    if (k < 1) frame = requestAnimationFrame(step)
    else onEnd?.()
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
