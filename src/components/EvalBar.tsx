import { winPct } from '@/lib/analysis'
import { cx } from './ui'

/** Vertical evaluation bar. `cp` is from White's point of view. */
export function EvalBar({ cp, flipped, className }: { cp: number; flipped?: boolean; className?: string }) {
  const white = winPct(cp)
  return (
    <div className={cx('relative w-4 overflow-hidden rounded-md border border-line bg-[#2b2c2f]', className)} role="img" aria-label={`Evaluation ${cp > 0 ? 'favours White' : cp < 0 ? 'favours Black' : 'is equal'}`}>
      <div className={cx('absolute inset-x-0 bg-[#fafaf7] transition-all duration-300', flipped ? 'top-0' : 'bottom-0')} style={{ height: `${white}%` }} />
    </div>
  )
}
