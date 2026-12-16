import { useActivity } from '../activity'
import { BoboOrb, orbStateFor } from './BoboOrb'

/**
 * What the assistant is doing right now: one quiet line where the reply will appear, a small orb and the live status.
 * It fades in after a beat (see .activity in index.css), so an answer that is ready immediately never flashes a loader.
 */
export function ActivityIndicator() {
  const { text, step } = useActivity()
  const line = text ?? 'Understanding your request…'
  return (
    <div role="status" aria-live="polite" data-testid="activity" className="activity flex items-center gap-2.5 px-2 py-1.5">
      <BoboOrb state={orbStateFor(line)} size={20} />
      <span key={line} className="activity-text min-w-0 text-[13.5px] leading-snug">
        {step && <span className="text-muted">Step {step.n} of {step.of} · </span>}
        <span className="activity-shine">{line}</span>
      </span>
    </div>
  )
}
