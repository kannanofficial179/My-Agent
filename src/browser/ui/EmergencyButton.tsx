import { OctagonX } from 'lucide-react'
import { emergencyStop } from '../safety'

/** Fires on press, not on release, and waits for nothing. */
export function EmergencyButton() {
  return (
    <button type="button" data-testid="emergency-stop" onPointerDown={(e) => { if (e.button === 0) emergencyStop() }} onClick={(e) => { if (e.detail === 0) emergencyStop() /* keyboard */ }}
      className={'inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-red-600 font-semibold text-white ring-2 ring-red-300/70 transition hover:bg-red-500 focus-visible:outline-none focus-visible:ring-4 active:scale-[.98] min-h-12 w-full px-6 text-[15px] sm:w-auto'}>
      <OctagonX size={19} aria-hidden />Emergency stop all
    </button>
  )
}
