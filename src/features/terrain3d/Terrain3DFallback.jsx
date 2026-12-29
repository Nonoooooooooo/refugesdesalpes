import { Loader2, X } from 'lucide-react'

/** Fond de ciel visible tant que le relief n'est pas dessiné : jamais d'écran noir. */
export const SKY_BACKGROUND = 'linear-gradient(#8fbce6 0%, #dbe8f3 38%, #c3ccd4 62%, #aab4bd 100%)'

export function Terrain3DLoader({ text }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute left-1/2 top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-white/10 bg-black/80 px-4 py-2 text-xs text-white/90 shadow-lg"
    >
      <Loader2 size={14} className="animate-spin" />
      <span>{text}</span>
    </div>
  )
}

/** Cadre de la vue 3D affiché dès le clic, pendant le téléchargement du moteur 3D. */
export default function Terrain3DFallback({ onClose }) {
  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/90 p-2 sm:p-4">
      <div
        className="relative h-full w-full max-w-6xl overflow-hidden rounded-3xl border border-white/10 shadow-2xl"
        style={{ background: SKY_BACKGROUND }}
      >
        <button
          onClick={onClose}
          title="Fermer"
          className="absolute right-4 top-4 rounded-xl border border-white/10 bg-black/70 p-2 text-white/80 hover:text-white"
        >
          <X size={16} />
        </button>
        <Terrain3DLoader text="Ouverture de la vue 3D…" />
      </div>
    </div>
  )
}
