import React, { useState, useRef, useEffect, useCallback } from 'react'
import {
  X,
  RotateCw,
  Mountain,
  Compass,
  Maximize2,
  Minimize2,
  Satellite,
  Map as MapIcon,
  Eye,
  Globe2,
  ArrowUp,
  ArrowDown,
  Maximize,
} from 'lucide-react'
import { typeInfo } from '../../lib/types.jsx'
import { Map as MapLibreMap, Marker, NavigationControl } from './maplibre.js'
import { SKY_BACKGROUND, Terrain3DLoader } from './Terrain3DFallback.jsx'
import { animateCamera, placeCamera, targetDistance } from './camera.js'
import './terrain3d.css'

const DEM_SOURCE = 'mapterhorn-dem'

// Relief à l'échelle réelle par défaut ; l'exagération reste un choix volontaire
const DEFAULT_EXAGGERATION = 1
const EXAGGERATION_CHOICES = [
  { val: 1, label: 'Réel', title: "Relief à l'échelle réelle" },
  { val: 1.5, label: '1,5x', title: 'Relief exagéré 1,5 fois' },
  { val: 2, label: '2x', title: 'Relief exagéré 2 fois' },
  { val: 2.5, label: '2,5x', title: 'Relief exagéré 2,5 fois' },
]

// Au-delà de 2, un écran de téléphone (densité 3) dessine 2 fois plus de pixels sans détail visible en plus
const MAX_PIXEL_RATIO = 2

// Sur téléphone (`phone:`, et `phone-wide:` une fois couché), les panneaux flottants deviennent deux bandes noires
// pleine largeur, au-dessus et au-dessous de la carte. Les classes sans préfixe sont celles de l'ordinateur.
const PHONE_FLAT = 'phone:rounded-none phone:border-0 phone:bg-transparent phone:p-0 phone:shadow-none phone:backdrop-blur-none'
const PHONE_CELL = 'phone:h-11 phone:gap-0 phone:border-[#262626]'
const phoneChoice = (active) =>
  `phone:h-full phone:min-w-0 phone:flex-1 phone:justify-center phone:rounded-none phone:bg-transparent phone:px-0 phone:py-0 ${
    active ? 'phone:text-[#ffaa00] phone:shadow-[inset_0_-2px_0_#ffaa00]' : 'phone:text-[#a3a3a3] phone:shadow-none'
  }`
const PHONE_LABEL = 'phone:inline phone:pl-2.5 phone:pr-1 phone:text-[9px] phone:font-semibold phone:uppercase phone:tracking-[0.1em] phone:text-[#8a8a8a]'
const PHONE_SIDES = 'phone:pl-[env(safe-area-inset-left,0px)] phone:pr-[env(safe-area-inset-right,0px)]'

// Finesse des tuiles selon la distance [écart de zoom maximal à l'écran, densité tolérée au loin]
const AERIAL_DETAIL = [5, 1]
const POV_DETAIL = [9.314, 3]

// Ciel et brume lointaine, à la place du fond noir au-dessus des sommets
const SKY = {
  'sky-color': '#7fb2e5',
  'horizon-color': '#dbe8f3',
  'fog-color': '#dbe8f3',
  'fog-ground-blend': 0.75,
  'horizon-fog-blend': 0.6,
  'sky-horizon-blend': 0.7,
  'atmosphere-blend': 0,
}

function build3DStyle() {
  return {
    version: 8,
    sources: {
      // Une seule source d'altitude pour le relief ET l'ombrage : avec deux sources, MapLibre
      // téléchargeait plus de deux fois plus de tuiles (~180 Ko pièce), pour un ombrage à peine plus fin.
      [DEM_SOURCE]: {
        type: 'raster-dem',
        tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
        encoding: 'terrarium',
        tileSize: 512,
        maxzoom: 16,
        attribution: '&copy; Mapterhorn',
      },
      'esri-satellite': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 18,
        attribution: '&copy; Esri',
      },
      'osm-outdoor': {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '&copy; OpenStreetMap Contributors | Mapterhorn',
      },
    },
    layers: [
      {
        id: 'satellite-layer',
        type: 'raster',
        source: 'esri-satellite',
        layout: { visibility: 'none' },
      },
      {
        id: 'outdoor-layer',
        type: 'raster',
        source: 'osm-outdoor',
        layout: { visibility: 'visible' },
      },
      {
        id: 'hillshade-layer',
        type: 'hillshade',
        source: DEM_SOURCE,
        paint: {
          'hillshade-shadow-color': '#1e293b',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-exaggeration': 0.45,
        },
        layout: { visibility: 'visible' },
      },
    ],
    sky: SKY,
    terrain: { source: DEM_SOURCE, exaggeration: DEFAULT_EXAGGERATION },
  }
}

// Marqueur HTML 3D du refuge ; `update` le modifie sur place quand la fiche se complète
function createRefugeMarker() {
  const el = document.createElement('div')
  el.className = 'group relative flex flex-col items-center cursor-pointer pointer-events-auto'

  const badge = document.createElement('div')
  badge.className = 'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-white shadow-2xl border-2 border-white/90 backdrop-blur-md'
  const nameSpan = document.createElement('span')
  const altSpan = document.createElement('span')
  altSpan.className = 'opacity-90 font-normal'
  badge.append(nameSpan, altSpan)

  const arrow = document.createElement('div')
  arrow.className = 'h-2.5 w-2.5 rotate-45 transform -mt-1.5 shadow-md border-r-2 border-b-2 border-white/80'

  const dot = document.createElement('div')
  dot.className = 'h-2 w-2 rounded-full mt-0.5 opacity-80 ring-2 ring-white'

  el.append(badge, arrow, dot)

  const update = ({ nom, alt, color }) => {
    nameSpan.textContent = nom || 'Point'
    altSpan.textContent = alt ? `(${alt}m)` : ''
    altSpan.hidden = !alt
    for (const part of [badge, arrow, dot]) part.style.background = color
  }

  return { marker: new Marker({ element: el, anchor: 'bottom' }), update }
}

function getCardinalLabel(deg) {
  const normalized = ((deg % 360) + 360) % 360
  const cardinals = [
    { label: 'N (Nord)', short: 'N' },
    { label: 'NE (Nord-Est)', short: 'NE' },
    { label: 'E (Est)', short: 'E' },
    { label: 'SE (Sud-Est)', short: 'SE' },
    { label: 'S (Sud)', short: 'S' },
    { label: 'SO (Sud-Ouest)', short: 'SO' },
    { label: 'O (Ouest)', short: 'O' },
    { label: 'NO (Nord-Ouest)', short: 'NO' },
  ]
  const idx = Math.round(normalized / 45) % 8
  return cardinals[idx]
}

export default function Terrain3DModal({ point, onClose }) {
  const containerRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const markerRef = useRef(null)

  // 'vide' : rien de dessiné · 'partiel' : la vue se précise · 'pret' · 'echec' : aucune tuile reçue
  const [loadPhase, setLoadPhase] = useState('vide')
  const [isSlow, setIsSlow] = useState(false)
  const [viewMode, setViewMode] = useState('orbit') // 'orbit' | 'pov'
  const [isRotating, setIsRotating] = useState(false)
  const [exaggeration, setExaggeration] = useState(DEFAULT_EXAGGERATION)
  const [base3d, setBase3d] = useState('outdoor') // 'outdoor' | 'satellite'
  const [isFullscreen, setIsFullscreen] = useState(false)

  // POV Mode State
  const [povBearing, setPovBearing] = useState(45)
  const [povPitch, setPovPitch] = useState(83)
  const [eyeHeight, setEyeHeight] = useState(8) // en mètres au-dessus du sol
  const [povFov, setPovFov] = useState(75) // Champ de vision large (75° par défaut au lieu des 36° standards)

  // Refs pour interactions fluides sans re-render React à chaque pixel
  const povBearingRef = useRef(45)
  const povPitchRef = useRef(83)
  const eyeHeightRef = useRef(8)
  const povFovRef = useRef(75)
  const cachedAltitudeRef = useRef(null)
  const stopAnimationRef = useRef(null)

  // Drag souris / tactile incrémental fluide
  const isDraggingRef = useRef(false)
  const lastPosRef = useRef({ x: 0, y: 0 })
  const pendingRafRef = useRef(null)

  const modalRef = useRef(null)
  const animFrameRef = useRef(null)

  const { color, Icon, label } = typeInfo(point?.type)
  const markerUpdateRef = useRef(null)

  // `point` est un nouvel objet à chaque rendu de la fiche : ne dépendre que de ses valeurs,
  // sinon la carte 3D entière était détruite et rechargée quand les détails du refuge arrivaient
  const lng = point?.lng
  const lat = point?.lat
  const nom = point?.nom
  const alt = point?.alt

  // Altitude réelle du sol au refuge. Celle du terrain dessiné passe avant celle de la fiche, qui peut en
  // différer de plusieurs dizaines de mètres et placer la caméra sous terre ; gardée en cache pour rester
  // stable pendant les gestes, `refresh` la relit quand des tuiles plus précises sont arrivées.
  const getRefugeAltitude = useCallback(
    (refresh = false) => {
      if (cachedAltitudeRef.current != null && !refresh) return cachedAltitudeRef.current
      const drawn = mapInstanceRef.current?.queryTerrainElevation([lng, lat])
      if (drawn > 0) {
        cachedAltitudeRef.current = drawn / exaggeration
        return cachedAltitudeRef.current
      }
      return cachedAltitudeRef.current ?? (Number(alt) || 2000)
    },
    [lng, lat, alt, exaggeration]
  )

  // Interrompt l'animation de caméra POV en cours
  const stopPOVAnimation = useCallback(() => {
    stopAnimationRef.current?.()
    stopAnimationRef.current = null
  }, [])

  // Applique la caméra POV : au refuge, à la hauteur choisie au-dessus du sol affiché
  const applyPOVCamera = useCallback(
    (bearing, pitch, customHeight, animate = false, duration = 600) => {
      const map = mapInstanceRef.current
      if (!map) return
      stopPOVAnimation()
      const height = customHeight ?? eyeHeightRef.current
      const alt3d = getRefugeAltitude() * exaggeration + height
      const camera = { lng, lat, alt: alt3d, bearing, pitch, fov: povFovRef.current, distance: targetDistance(height) }
      if (!animate) placeCamera(map, camera)
      else stopAnimationRef.current = animateCamera(map, camera, duration, () => { stopAnimationRef.current = null })
    },
    [getRefugeAltitude, stopPOVAnimation, lng, lat, exaggeration]
  )

  // Applique le champ de vision (Field of View)
  const applyFOV = useCallback((fovValue) => {
    const map = mapInstanceRef.current
    if (!map) return
    try {
      if (typeof map.setVerticalFieldOfView === 'function') {
        map.setVerticalFieldOfView(fovValue)
      }
    } catch (e) {
      console.warn('setVerticalFieldOfView error:', e)
    }
  }, [])

  // Initialisation de la carte MapLibre 3D avec Mapterhorn DEM
  useEffect(() => {
    if (!containerRef.current || lng == null || lat == null) return

    let map
    try {
      map = new MapLibreMap({
        container: containerRef.current,
        style: build3DStyle(),
        center: [lng, lat],
        zoom: 13.5,
        pitch: 72,
        bearing: 45,
        maxPitch: 85,
        attributionControl: false,
        pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
      })
    } catch (err) {
      // WebGL indisponible (navigateur ancien, mémoire graphique saturée)
      console.warn('Vue 3D indisponible :', err)
      setLoadPhase('echec')
      return
    }

    mapInstanceRef.current = map
    window.__map3d = map

    map.addControl(new NavigationControl({ visualizePitch: true }), 'bottom-right')

    // Vue très inclinée : moins de tuiles au loin, où elles ne couvrent que quelques pixels
    map.once('style.load', () => map.setSourceTileLodParams(...AERIAL_DETAIL))

    // Le marqueur n'attend pas la fin du chargement : il montre tout de suite où est le refuge
    const { marker, update } = createRefugeMarker()
    marker.setLngLat([lng, lat]).addTo(map)
    markerRef.current = marker
    markerUpdateRef.current = update

    // Le message reste affiché tant que la vue n'est pas complète
    setLoadPhase('vide')
    setIsSlow(false)
    let drawn = false
    const onData = (e) => {
      if (!e.tile || e.sourceId === DEM_SOURCE) return
      drawn = true
      map.off('data', onData)
      map.once('render', () => setLoadPhase((p) => (p === 'vide' ? 'partiel' : p)))
    }
    map.on('data', onData)
    map.once('idle', () => setLoadPhase(drawn ? 'pret' : 'echec'))
    const slowTimer = setTimeout(() => setIsSlow(true), 10000)

    return () => {
      clearTimeout(slowTimer)
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
      if (pendingRafRef.current) cancelAnimationFrame(pendingRafRef.current)
      pendingRafRef.current = null
      stopAnimationRef.current?.()
      stopAnimationRef.current = null
      cachedAltitudeRef.current = null
      map.remove()
      mapInstanceRef.current = null
      markerRef.current = null
      markerUpdateRef.current = null
      // Ne pas retenir la carte fermée en mémoire (tuiles et textures), précieuse sur iPhone
      if (window.__map3d === map) window.__map3d = null
    }
  }, [lng, lat])

  // Nom, altitude et couleur du marqueur, complétés quand les détails de la fiche arrivent
  useEffect(() => {
    markerUpdateRef.current?.({ nom, alt, color })
  }, [nom, alt, color, lng, lat])

  // En vue POV, le sol se précise quand les tuiles détaillées arrivent : recaler la caméra à la bonne hauteur
  useEffect(() => {
    const map = mapInstanceRef.current
    if (viewMode !== 'pov' || !map) return
    const onIdle = () => {
      if (isDraggingRef.current) return
      const before = getRefugeAltitude()
      if (Math.abs(getRefugeAltitude(true) - before) < 1) return
      applyPOVCamera(povBearingRef.current, povPitchRef.current, eyeHeightRef.current, true)
    }
    // Téléphone tourné, fenêtre redimensionnée : MapLibre garde le point visé et déplace la caméra, qui quittait le
    // refuge de près de 200 m. Une animation en cours se recale d'elle-même à l'image suivante.
    const onResize = () => {
      if (!stopAnimationRef.current) applyPOVCamera(povBearingRef.current, povPitchRef.current)
    }
    map.on('idle', onIdle)
    map.on('resize', onResize)
    return () => {
      map.off('idle', onIdle)
      map.off('resize', onResize)
    }
  }, [viewMode, getRefugeAltitude, applyPOVCamera])

  // Bascule Mode Orbite / Mode POV
  const handleSwitchMode = (mode) => {
    if (mode === viewMode) return
    const map = mapInstanceRef.current
    if (!map) return

    if (mode === 'pov') {
      setViewMode('pov')
      // Laisser la caméra fixer l'altitude du point visé, au lieu de la recaler sur le sol
      map.stop()
      map.setCenterClampedToGround(false)
      map.setSourceTileLodParams(...POV_DETAIL)
      getRefugeAltitude(true)
      // Désactiver les contrôles par défaut pouvant interférer avec la rotation de tête
      map.dragPan.disable()
      map.dragRotate.disable()
      map.touchZoomRotate.disable()
      map.touchPitch.disable()
      map.doubleClickZoom.disable()

      // Masquer le marqueur à la position de la caméra pour ne pas obstruer la vue
      if (markerRef.current) {
        const el = markerRef.current.getElement()
        if (el) el.style.display = 'none'
      }

      const currentBearing = Math.round(map.getBearing() || 45)
      povBearingRef.current = currentBearing
      setPovBearing(currentBearing)

      // Descente jusqu'au refuge, en élargissant le champ de vision pour une vue panoramique immersive
      applyPOVCamera(currentBearing, povPitchRef.current, undefined, true, 1800)
    } else {
      setViewMode('orbit')
      stopPOVAnimation()
      map.setCenterClampedToGround(true)
      map.setSourceTileLodParams(...AERIAL_DETAIL)
      // Réactiver les contrôles par défaut
      map.dragPan.enable()
      map.dragRotate.enable()
      map.touchZoomRotate.enable()
      map.touchPitch.enable()
      map.doubleClickZoom.enable()

      // Rétablir le FOV standard pour la vue aérienne
      applyFOV(36.87)

      // Réafficher le marqueur
      if (markerRef.current) {
        const el = markerRef.current.getElement()
        if (el) el.style.display = 'flex'
      }

      map.flyTo({
        center: [lng, lat],
        zoom: 13.5,
        pitch: 72,
        bearing: povBearingRef.current || 45,
        duration: 1400,
        essential: true,
      })
    }
  }

  // Changement de fond de carte
  const handleBaseChange = (mode) => {
    setBase3d(mode)
    const map = mapInstanceRef.current
    if (!map) return

    if (mode === 'satellite') {
      if (map.getLayer('satellite-layer')) map.setLayoutProperty('satellite-layer', 'visibility', 'visible')
      if (map.getLayer('outdoor-layer')) map.setLayoutProperty('outdoor-layer', 'visibility', 'none')
      if (map.getLayer('hillshade-layer')) map.setLayoutProperty('hillshade-layer', 'visibility', 'none')
    } else {
      if (map.getLayer('satellite-layer')) map.setLayoutProperty('satellite-layer', 'visibility', 'none')
      if (map.getLayer('outdoor-layer')) map.setLayoutProperty('outdoor-layer', 'visibility', 'none')
      if (map.getLayer('outdoor-layer')) map.setLayoutProperty('outdoor-layer', 'visibility', 'visible')
      if (map.getLayer('hillshade-layer')) map.setLayoutProperty('hillshade-layer', 'visibility', 'visible')
    }
  }

  // Ajustement du relief
  const handleExaggerationChange = (val) => {
    setExaggeration(val)
    cachedAltitudeRef.current = null
    const map = mapInstanceRef.current
    if (map) {
      try {
        map.setTerrain({ source: DEM_SOURCE, exaggeration: val })
      } catch (err) {
        console.warn('setTerrain error:', err)
      }
      if (viewMode === 'pov') {
        applyPOVCamera(povBearingRef.current, povPitchRef.current, eyeHeightRef.current, true)
      }
    }
  }

  // Hauteur de vue POV (terrasse, balcon, promontoire)
  const handleEyeHeightChange = (h) => {
    setEyeHeight(h)
    eyeHeightRef.current = h
    if (viewMode === 'pov') {
      applyPOVCamera(povBearingRef.current, povPitchRef.current, h, true)
    }
  }

  // Changement du champ de vision (FOV) en mode POV
  const handleFovChange = (val) => {
    setPovFov(val)
    povFovRef.current = val
    if (viewMode === 'pov') {
      // Recalcule aussi la position : changer le champ seul éloignait la caméra du refuge (jusqu'à 100 m)
      applyPOVCamera(povBearingRef.current, povPitchRef.current, eyeHeightRef.current, true)
    }
  }

  // Orientation rapide cardinale POV (N, E, S, O)
  const handleLookDirection = (targetBearing) => {
    povBearingRef.current = targetBearing
    setPovBearing(targetBearing)
    if (viewMode === 'pov') {
      applyPOVCamera(targetBearing, povPitchRef.current, eyeHeightRef.current, true)
    } else {
      const map = mapInstanceRef.current
      if (map) map.easeTo({ bearing: targetBearing, duration: 800 })
    }
  }

  // Ajustement de l'inclinaison du regard POV (vers les sommets ou la vallée)
  const handlePitchAdjust = useCallback(
    (delta) => {
      const nextPitch = Math.min(85, Math.max(68, povPitchRef.current + delta))
      povPitchRef.current = nextPitch
      setPovPitch(Math.round(nextPitch))
      if (viewMode === 'pov') {
        applyPOVCamera(povBearingRef.current, nextPitch, eyeHeightRef.current, true)
      }
    },
    [viewMode, applyPOVCamera]
  )

  // Animation de rotation (Orbite ou Panorama POV à 360°)
  useEffect(() => {
    const rotate = () => {
      const map = mapInstanceRef.current
      if (!isRotating || !map) return

      if (viewMode === 'orbit') {
        const currentBearing = map.getBearing()
        map.setBearing((currentBearing + 0.25) % 360)
      } else {
        // En mode POV : rotation panoramique sur soi-même depuis le refuge
        const nextBearing = (povBearingRef.current + 0.18) % 360
        povBearingRef.current = nextBearing
        applyPOVCamera(nextBearing, povPitchRef.current, eyeHeightRef.current, false)
        // Mettre à jour l'affichage de la boussole de temps à autre
        if (Math.round(nextBearing) % 2 === 0) {
          setPovBearing(Math.round(nextBearing))
        }
      }

      animFrameRef.current = requestAnimationFrame(rotate)
    }

    if (isRotating) {
      animFrameRef.current = requestAnimationFrame(rotate)
    } else if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current)
    }

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
    }
  }, [isRotating, viewMode, applyPOVCamera])

  // Drag souris / tactile incrémental ultra-fluide avec RequestAnimationFrame
  const handlePointerDown = (e) => {
    if (viewMode !== 'pov') return
    if (e.target.closest('button, input, a, [role="button"]')) return

    isDraggingRef.current = true
    lastPosRef.current = { x: e.clientX, y: e.clientY }
    setIsRotating(false)
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {}
  }

  const handlePointerMove = (e) => {
    if (!isDraggingRef.current || viewMode !== 'pov') return

    const dx = e.clientX - lastPosRef.current.x
    const dy = e.clientY - lastPosRef.current.y
    lastPosRef.current = { x: e.clientX, y: e.clientY }

    // Déplacement relatif incrémental doux (0.2° par pixel)
    const nextBearing = ((povBearingRef.current - dx * 0.2) % 360 + 360) % 360
    const nextPitch = Math.min(85, Math.max(68, povPitchRef.current + dy * 0.1))

    povBearingRef.current = nextBearing
    povPitchRef.current = nextPitch

    // Rendu sur le cycle RequestAnimationFrame pour une fluidité 60-120fps sans freeze
    if (!pendingRafRef.current) {
      pendingRafRef.current = requestAnimationFrame(() => {
        pendingRafRef.current = null
        applyPOVCamera(povBearingRef.current, povPitchRef.current, eyeHeightRef.current, false)
      })
    }
  }

  const handlePointerUp = (e) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false
      try {
        e.currentTarget.releasePointerCapture?.(e.pointerId)
      } catch {}
      // Synchronisation du state React à la fin du geste
      setPovBearing(Math.round(povBearingRef.current))
      setPovPitch(Math.round(povPitchRef.current))
    }
  }

  // Raccourcis clavier (Échap pour fermer, Flèches pour tourner la tête en mode POV)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }
      if (viewMode === 'pov') {
        if (e.key === 'ArrowLeft') {
          const next = ((povBearingRef.current - 4) % 360 + 360) % 360
          povBearingRef.current = next
          setPovBearing(Math.round(next))
          applyPOVCamera(next, povPitchRef.current, eyeHeightRef.current, false)
        } else if (e.key === 'ArrowRight') {
          const next = (povBearingRef.current + 4) % 360
          povBearingRef.current = next
          setPovBearing(Math.round(next))
          applyPOVCamera(next, povPitchRef.current, eyeHeightRef.current, false)
        } else if (e.key === 'ArrowUp') {
          handlePitchAdjust(1.5)
        } else if (e.key === 'ArrowDown') {
          handlePitchAdjust(-1.5)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, viewMode, applyPOVCamera, handlePitchAdjust])

  // Recentrer la vue
  const resetCamera = () => {
    const map = mapInstanceRef.current
    if (!map) return
    if (viewMode === 'pov') {
      povBearingRef.current = 45
      povPitchRef.current = 83
      setPovBearing(45)
      setPovPitch(83)
      applyPOVCamera(45, 83, eyeHeightRef.current, true)
    } else {
      map.flyTo({
        center: [lng, lat],
        zoom: 13.5,
        pitch: 72,
        bearing: 45,
        essential: true,
        duration: 1200,
      })
    }
  }

  // Bascule plein écran
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      modalRef.current?.requestFullscreen?.().catch(() => {})
      setIsFullscreen(true)
    } else {
      document.exitFullscreen?.().catch(() => {})
      setIsFullscreen(false)
    }
  }

  if (!point) return null

  const currentDir = getCardinalLabel(povBearing)
  // Absent sur iPhone, où une page ne peut pas passer en plein écran
  const canFullscreen = Boolean(document.fullscreenEnabled)

  return (
    <div
      ref={modalRef}
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/90 p-2 sm:p-4 animate-in fade-in duration-200 phone:h-dvh phone:bg-black phone:p-0"
    >
      <div className="relative flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-neutral-950 shadow-2xl backdrop-blur-2xl phone:rounded-none phone:border-0">
        {/* ─── Header de la modale ─── */}
        <header
          className={`absolute left-4 right-4 top-4 z-20 flex flex-wrap items-center justify-between gap-3 pointer-events-none phone:static phone:grid phone:shrink-0 phone:grid-cols-[minmax(0,1fr)_2.75rem_2.75rem] phone:gap-0 phone:border-b phone:border-[#2b2b2b] phone:bg-black phone:pt-[env(safe-area-inset-top,0px)] ${PHONE_SIDES} ${
            canFullscreen
              ? 'phone-wide:grid-cols-[minmax(0,1fr)_17rem_5.5rem_2.75rem_2.75rem]'
              : 'phone-wide:grid-cols-[minmax(0,1fr)_17rem_5.5rem_0_2.75rem]'
          }`}
        >
          {/* Info point & badge sobre */}
          <div
            className={`pointer-events-auto flex items-center gap-3 rounded-2xl px-3.5 py-2 shadow-xl backdrop-blur-xl bg-black/60 border border-white/10 ${PHONE_FLAT} phone:row-start-1 phone:h-12 phone:min-w-0 phone:gap-2.5 phone:pl-3 phone:pr-2 ${
              canFullscreen ? '' : 'phone:col-span-2 phone-wide:col-span-1'
            }`}
          >
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-sm phone:rounded-sm"
              style={{ background: color }}
            >
              <Icon size={16} className="text-white" />
            </span>
            <div className="phone:min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-white tracking-wide phone:truncate">
                  {point.nom || 'Point 3D'}
                </h2>
                <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/70 border border-white/10 phone:hidden">
                  Relief 3D
                </span>
              </div>
              <p className={`text-[11px] text-white/60 phone:truncate ${viewMode === 'pov' ? 'phone:hidden' : ''}`}>
                {point.alt ? `${point.alt} m` : ''} {point.alt && point.type ? '·' : ''} {label || point.type}
              </p>
              {/* Sur téléphone, le cap et la hauteur prennent cette ligne au lieu de flotter sur la carte */}
              {viewMode === 'pov' && (
                <p className="font-din hidden truncate text-xs text-[#a3a3a3] phone:block">
                  <span className="text-[#ffaa00]">{currentDir.label}</span> · Hauteur +{eyeHeight} m · Angle {povPitch}°
                </p>
              )}
            </div>
          </div>

          {/* Sélecteur de mode : Orbite aérienne vs Vue POV depuis le refuge */}
          <div className={`pointer-events-auto flex rounded-xl bg-black/60 p-1 border border-white/10 backdrop-blur-xl shadow-xl ${PHONE_FLAT} ${PHONE_CELL} phone:row-start-2 phone:border-t phone-wide:col-start-2 phone-wide:row-start-1 phone-wide:h-12 phone-wide:border-l phone-wide:border-t-0`}>
            <button
              onClick={() => handleSwitchMode('orbit')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                viewMode === 'orbit'
                  ? 'bg-white/20 text-white font-semibold shadow-sm'
                  : 'text-white/60 hover:text-white hover:bg-white/5'
              } ${phoneChoice(viewMode === 'orbit')}`}
            >
              <Globe2 size={13} />
              <span>Vue Aérienne</span>
            </button>
            <button
              onClick={() => handleSwitchMode('pov')}
              title="Visualiser le panorama depuis le refuge, à hauteur d'homme avec grand angle"
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                viewMode === 'pov'
                  ? 'bg-white/20 text-white font-semibold shadow-sm'
                  : 'text-white/60 hover:text-white hover:bg-white/5'
              } ${phoneChoice(viewMode === 'pov')}`}
            >
              <Eye size={13} />
              <span>POV Refuge</span>
            </button>
          </div>

          {/* Actions : Carte/Satellite, Plein écran & Fermer */}
          <div className="pointer-events-auto flex items-center gap-1.5 phone:contents">
            {/* Bascule Carte Topo / Satellite */}
            <div className={`flex rounded-xl bg-black/60 p-1 border border-white/10 backdrop-blur-xl ${PHONE_FLAT} ${PHONE_CELL} phone:col-span-2 phone:col-start-2 phone:row-start-2 phone:border-l phone:border-t phone-wide:col-span-1 phone-wide:col-start-3 phone-wide:row-start-1 phone-wide:h-12 phone-wide:border-t-0`}>
              <button
                onClick={() => handleBaseChange('outdoor')}
                title="Fond topographique"
                aria-pressed={base3d === 'outdoor'}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  base3d === 'outdoor'
                    ? 'bg-white/20 text-white font-semibold'
                    : 'text-white/60 hover:text-white'
                } ${phoneChoice(base3d === 'outdoor')}`}
              >
                <MapIcon size={12} className="phone:size-4" />
                <span className="hidden sm:inline phone:hidden">Topo</span>
              </button>
              <button
                onClick={() => handleBaseChange('satellite')}
                title="Fond satellite"
                aria-pressed={base3d === 'satellite'}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  base3d === 'satellite'
                    ? 'bg-white/20 text-white font-semibold'
                    : 'text-white/60 hover:text-white'
                } ${phoneChoice(base3d === 'satellite')}`}
              >
                <Satellite size={12} className="phone:size-4" />
                <span className="hidden sm:inline phone:hidden">Satellite</span>
              </button>
            </div>

            {canFullscreen && (
              <button
                onClick={toggleFullscreen}
                title="Plein écran"
                className={`rounded-xl p-2 text-white/70 hover:text-white bg-black/60 backdrop-blur-xl border border-white/10 transition-colors ${PHONE_FLAT} phone:col-start-2 phone:row-start-1 phone-wide:col-start-4 phone:grid phone:h-12 phone:place-items-center`}
              >
                {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            )}
            <button
              onClick={onClose}
              title="Fermer (Échap)"
              className={`rounded-xl p-2 text-white/70 hover:text-white hover:bg-red-500/20 hover:border-red-500/30 bg-black/60 backdrop-blur-xl border border-white/10 transition-colors ${PHONE_FLAT} phone:col-start-3 phone:row-start-1 phone-wide:col-start-5 phone:grid phone:h-12 phone:place-items-center phone:text-white`}
            >
              <X size={16} className="phone:size-5" />
            </button>
          </div>
        </header>

        {/* ─── Conteneur MapLibre WebGL avec support drag POV ─── */}
        <div
          style={{ background: SKY_BACKGROUND }}
          className={`terrain3d relative h-full w-full phone:mb-[calc(2.75rem+1px+env(safe-area-inset-bottom,0px))] phone:h-auto phone:min-h-0 phone:flex-1 ${
            viewMode === 'pov' ? 'terrain3d-pov cursor-grab active:cursor-grabbing select-none' : ''
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div ref={containerRef} className="h-full w-full" />

          {/* Indication et boussole flottante en mode POV */}
          {viewMode === 'pov' && (
            <div className="phone:hidden pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1.5 animate-in fade-in duration-300">
              <div className="flex items-center gap-2 rounded-full bg-black/65 px-3.5 py-1 text-xs text-white/90 backdrop-blur-md border border-white/10 shadow-lg">
                <Compass size={13} className="text-white/70" />
                <span className="font-semibold">{currentDir.label}</span>
                <span className="text-white/40">·</span>
                <span className="text-white/70">Hauteur : +{eyeHeight}m</span>
                <span className="text-white/40">·</span>
                <span className="text-white/70">Angle : {povPitch}°</span>
              </div>
              <div className="hidden sm:block text-[10px] text-white/60 bg-black/40 px-2.5 py-0.5 rounded-full border border-white/5 backdrop-blur-sm">
                Faites glisser pour regarder à 360° ou utilisez ← →
              </div>
            </div>
          )}

          {loadPhase === 'vide' && (
            <Terrain3DLoader
              text={isSlow ? 'Connexion lente, le relief arrive…' : 'Chargement du relief 3D…'}
            />
          )}
          {loadPhase === 'partiel' && (
            <div
              role="status"
              className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 animate-pulse whitespace-nowrap rounded-full border border-white/10 bg-black/70 px-3 py-1 text-[11px] text-white/85 sm:bottom-20 phone:bottom-16"
            >
              {isSlow ? 'Connexion lente, la vue se précise…' : 'La vue se précise…'}
            </div>
          )}
          {loadPhase === 'echec' && (
            <div
              role="alert"
              className="pointer-events-none absolute left-1/2 top-1/2 z-10 w-64 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/10 bg-black/80 px-4 py-3 text-center text-xs text-white/90"
            >
              Le relief n'a pas pu se charger. Vérifiez la connexion, puis rouvrez la vue 3D.
            </div>
          )}
        </div>

        {/* ─── Barre de commandes 3D en bas ───
            Sur téléphone, la 2e rangée de la vue POV recouvre le bas de la carte au lieu de la rétrécir :
            redimensionner la carte pendant le vol de la caméra la faisait arriver à côté du refuge */}
        <footer className={`absolute bottom-4 left-4 right-4 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none phone:inset-x-0 phone:bottom-0 phone:border-t phone:border-[#2b2b2b] phone:bg-black phone:pb-[env(safe-area-inset-bottom,0px)] ${PHONE_SIDES}`}>
          <div className={`pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-2xl p-1.5 shadow-2xl backdrop-blur-xl bg-black/65 border border-white/10 ${PHONE_FLAT} phone:w-full phone:gap-0`}>
            {/* Bouton Orbite / Panorama 360° */}
            <button
              onClick={() => setIsRotating((r) => !r)}
              title={
                isRotating
                  ? 'Arrêter la rotation 360°'
                  : viewMode === 'pov'
                  ? 'Lancer le panorama 360° depuis le refuge'
                  : 'Lancer la rotation 360°'
              }
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-all ${
                isRotating
                  ? 'border border-amber-400/50 bg-amber-500/25 text-amber-200'
                  : 'bg-white/10 text-white/80 hover:text-white hover:bg-white/15'
              } ${PHONE_FLAT} phone:h-11 phone:w-[4.5rem] phone:justify-center ${isRotating ? 'phone:text-[#ffaa00]' : ''}`}
            >
              <RotateCw size={13} className={isRotating ? 'animate-spin' : ''} />
              <span className="hidden phone:inline">{isRotating ? 'Pause' : '360°'}</span>
              <span className="phone:hidden">
                {isRotating
                  ? 'Pause 360°'
                  : viewMode === 'pov'
                  ? 'Panorama 360°'
                  : 'Rotation 360°'}
              </span>
            </button>

            {/* Bouton Recentrer */}
            <button
              onClick={resetCamera}
              title="Recentrer et réinitialiser l'angle"
              className={`flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-medium text-white/80 hover:text-white transition-colors ${PHONE_FLAT} ${PHONE_CELL} phone:w-11 phone:justify-center phone:border-x`}
            >
              <Compass size={13} className="phone:size-4" />
              <span className="hidden sm:inline phone:hidden">Recentrer</span>
            </button>

            <div className="mx-1 h-4 w-px bg-white/15 phone:hidden" />

            {/* Commandes spécifiques au mode POV */}
            {viewMode === 'pov' ? (
              <>
                {/* Orientations cardinales rapides */}
                <div className={`flex items-center gap-1 text-[11px] text-white/70 px-1 ${PHONE_CELL} phone:min-w-0 phone:flex-1 phone:px-0`}>
                  <span className="hidden md:inline phone:hidden text-white/50">Regard :</span>
                  {[
                    { label: 'N', deg: 0 },
                    { label: 'E', deg: 90 },
                    { label: 'S', deg: 180 },
                    { label: 'O', deg: 270 },
                  ].map((dir) => (
                    <button
                      key={dir.label}
                      onClick={() => handleLookDirection(dir.deg)}
                      title={`Regarder vers le ${dir.label}`}
                      className={`rounded-lg px-2 py-0.5 text-xs font-medium text-white/60 hover:text-white hover:bg-white/10 transition-colors ${phoneChoice(currentDir.short === dir.label)}`}
                    >
                      {dir.label}
                    </button>
                  ))}
                </div>

                <div className="mx-1 h-4 w-px bg-white/15 phone:hidden" />

                {/* Téléphone : filet qui sépare les deux rangées et force le retour à la ligne */}
                <div className="order-2 hidden h-px basis-full bg-[#262626] phone:block phone-wide:hidden" />

                {/* Champ de vision (FOV / Grand angle) */}
                <div className={`flex items-center gap-1 text-[11px] text-white/70 px-1 ${PHONE_CELL} phone:order-3 phone:w-[47%] phone:px-0 phone-wide:w-auto phone-wide:flex-1 phone-wide:border-l`}>
                  <Maximize size={12} className="text-white/50 phone:hidden" />
                  <span className={`hidden lg:inline text-white/50 ${PHONE_LABEL}`}>
                    Vision<span className="phone:hidden"> :</span>
                  </span>
                  {[
                    { val: 60, label: '60°' },
                    { val: 75, label: '75°', detail: ' Large' },
                    { val: 85, label: '85°', detail: ' Maxi' },
                  ].map((f) => (
                    <button
                      key={f.val}
                      onClick={() => handleFovChange(f.val)}
                      title={`Champ de vision ${f.label}${f.detail ?? ''}`}
                      className={`rounded-lg px-2 py-0.5 text-xs font-medium transition-colors ${
                        povFov === f.val
                          ? 'bg-white/20 text-white font-semibold'
                          : 'text-white/50 hover:text-white hover:bg-white/10'
                      } ${phoneChoice(povFov === f.val)}`}
                    >
                      {f.label}
                      {f.detail && <span className="phone:hidden">{f.detail}</span>}
                    </button>
                  ))}
                </div>

                <div className="mx-1 h-4 w-px bg-white/15 phone:hidden" />

                {/* Inclinaison du regard (Sommets / Vallée) */}
                <div className={`flex items-center gap-0.5 text-[11px] text-white/70 px-1 ${PHONE_CELL} phone:order-1 phone:w-[5.5rem] phone:border-l phone:px-0`}>
                  <span className="hidden md:inline phone:hidden text-white/50 mr-1">Angle :</span>
                  <button
                    onClick={() => handlePitchAdjust(2)}
                    title="Lever les yeux vers les sommets"
                    className={`flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-xs font-medium text-white/60 hover:text-white hover:bg-white/10 transition-colors ${phoneChoice(false)}`}
                  >
                    <ArrowUp size={11} className="phone:size-4" />
                    <span className="hidden lg:inline phone:hidden">Haut</span>
                  </button>
                  <button
                    onClick={() => handlePitchAdjust(-2)}
                    title="Baisser les yeux vers la vallée"
                    className={`flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-xs font-medium text-white/60 hover:text-white hover:bg-white/10 transition-colors ${phoneChoice(false)}`}
                  >
                    <ArrowDown size={11} className="phone:size-4" />
                    <span className="hidden lg:inline phone:hidden">Bas</span>
                  </button>
                </div>

                <div className="mx-1 h-4 w-px bg-white/15 phone:hidden" />

                {/* Hauteur du point de vue */}
                <div className={`flex items-center gap-1 text-[11px] text-white/70 px-1 ${PHONE_CELL} phone:order-4 phone:w-[53%] phone:border-l phone:px-0 phone-wide:w-auto phone-wide:flex-1`}>
                  <span className={`hidden lg:inline text-white/50 ${PHONE_LABEL}`}>
                    Hauteur<span className="phone:hidden"> :</span>
                  </span>
                  {[
                    { val: 3, label: '3m' },
                    { val: 8, label: '8m' },
                    { val: 25, label: '25m' },
                  ].map((h) => (
                    <button
                      key={h.val}
                      onClick={() => handleEyeHeightChange(h.val)}
                      title={`Hauteur de vue +${h.val}m au-dessus du refuge`}
                      className={`rounded-lg px-2 py-0.5 text-xs font-medium transition-colors ${
                        eyeHeight === h.val
                          ? 'bg-white/20 text-white font-semibold'
                          : 'text-white/50 hover:text-white hover:bg-white/10'
                      } ${phoneChoice(eyeHeight === h.val)}`}
                    >
                      +{h.label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              /* Commandes spécifiques au mode Orbite : Facteur de relief */
              <div className={`flex items-center gap-1 text-[11px] text-white/70 px-1 ${PHONE_CELL} phone:min-w-0 phone:flex-1 phone:px-0`}>
                <Mountain size={12} className="text-white/50 phone:hidden" />
                <span className={`hidden md:inline text-white/50 ${PHONE_LABEL}`}>
                  Relief<span className="phone:hidden"> :</span>
                </span>
                {EXAGGERATION_CHOICES.map(({ val, label: text, title }) => (
                  <button
                    key={val}
                    onClick={() => handleExaggerationChange(val)}
                    title={title}
                    aria-pressed={exaggeration === val}
                    className={`rounded-lg px-2 py-0.5 text-xs font-medium transition-colors ${
                      exaggeration === val
                        ? 'bg-white/20 text-white font-semibold'
                        : 'text-white/50 hover:text-white hover:bg-white/10'
                    } ${phoneChoice(exaggeration === val)}`}
                  >
                    {text}
                  </button>
                ))}
              </div>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
