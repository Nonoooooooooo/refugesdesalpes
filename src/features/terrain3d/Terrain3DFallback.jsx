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
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/90 p-2 sm:p-4 phone:h-dvh phone:bg-black phone:p-0">
      <div
        className="relative h-full w-full max-w-6xl overflow-hidden rounded-3xl border border-white/10 shadow-2xl phone:rounded-none phone:border-0"
        style={{ background: SKY_BACKGROUND }}
      >
        {/* Téléphone : mêmes bandes noires que la vue 3D, pour que rien ne saute à son arrivée */}
        <div className="absolute inset-x-0 top-0 hidden h-[calc(5.75rem+1px+env(safe-area-inset-top,0px))] border-b border-[#2b2b2b] bg-black phone:block phone-wide:h-[calc(3rem+1px+env(safe-area-inset-top,0px))]" />
        <div className="absolute inset-x-0 bottom-0 hidden h-[calc(2.75rem+1px+env(safe-area-inset-bottom,0px))] border-t border-[#2b2b2b] bg-black phone:block" />
        <button
          onClick={onClose}
          title="Fermer"
          className="absolute right-4 top-4 rounded-xl border border-white/10 bg-black/70 p-2 text-white/80 hover:text-white phone:right-[env(safe-area-inset-right,0px)] phone:top-[env(safe-area-inset-top,0px)] phone:grid phone:h-12 phone:w-11 phone:place-items-center phone:rounded-none phone:border-0 phone:bg-transparent phone:text-white"
        >
          <X size={16} className="phone:size-5" />
        </button>
        <Terrain3DLoader text="Ouverture de la vue 3D…" />
      </div>
    </div>
  )
}
