import { useEffect, useRef, useState } from 'react'
import { animate, useReducedMotion } from 'framer-motion'
import { fmt } from '../logic'

/** A money figure that counts to its new value instead of jumping. Shows the exact value at once under Reduce motion. */
export function CountUp({ value, currency, className }: { value: number; currency: string; className?: string }) {
  const reduce = useReducedMotion(); const [shown, setShown] = useState(value); const from = useRef(value)
  useEffect(() => {
    if (reduce || from.current === value) { from.current = value; setShown(value); return }
    const c = animate(from.current, value, { duration: 0.6, ease: 'easeOut', onUpdate: (v) => setShown(Math.round(v)) })
    from.current = value; return () => c.stop()
  }, [value, reduce])
  return <span className={className} data-value={value}>{fmt(shown, currency)}</span>
}
