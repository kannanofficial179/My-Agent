import { OctagonX } from 'lucide-react'
import { emergencyStop } from '../access'

/** Fires on press, not on release, and waits for nothing. */
export function EmergencyButton({ compact }: { compact?: boolean }) {
  return (
    <button type="button" data-testid="emergency-stop" onPointerDown={(e) => { if (e.button === 0) void emergencyStop() }} onClick={(e) => { if (e.detail === 0) void emergencyStop() /* keyboard */ }}
      className={'inline-flex items-center justify-center gap-2 rounded-full bg-red-600 font-semibold text-white ring-2 ring-red-300/70 transition hover:bg-red-500 focus-visible:outline-none focus-visible:ring-4 active:scale-[.98] ' + (compact ? 'h-9 px-3.5 text-[13px]' : 'min-h-12 w-full px-6 text-[15px] sm:w-auto')}>
      <OctagonX size={compact ? 15 : 19} aria-hidden />{compact ? 'Stop all' : 'Emergency stop all'}
    </button>
  )
}
