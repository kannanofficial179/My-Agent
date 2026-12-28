import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Calculator, Delete } from 'lucide-react'
import { cx } from '@/components/ui'
import { inputCls } from '@/pa/forms'
import { calculate, isSum } from '../calc'
import { fmt, toMajor } from '../logic'

const KEYS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '.', '0', '⌫', '+', '(', ')', 'C', '='] as const
const WORD: Record<string, string> = { '÷': 'divide', '×': 'times', '−': 'minus', '+': 'plus', '⌫': 'Delete last', C: 'Clear', '=': 'Work out', '.': 'point', '(': 'open bracket', ')': 'close bracket' }
/** An amount, or a sum such as 5 × 100. The result shows while typing, and the keys are there for anyone who would rather tap. */
export function CalcField({ value, onChange, currency, label, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; currency: string; label: string; placeholder?: string; autoFocus?: boolean }) {
  const [pad, setPad] = useState(false), sum = isSum(value) ? calculate(value, currency) : null
  const press = (k: string) => { if (k === 'C') return onChange(''); if (k === '⌫') return onChange(value.trimEnd().slice(0, -1).trimEnd()); if (k === '=') { if (sum && !('error' in sum)) onChange(String(toMajor(sum.minor, currency))); return } onChange('÷×−+'.includes(k) ? `${value.trimEnd()} ${k} ` : value + k) }
  return <div>
    <div className="relative"><input autoFocus={autoFocus} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} autoComplete="off" className={cx(inputCls, 'h-12 pr-12 text-[17px] font-semibold tabular-nums placeholder:text-sm placeholder:font-normal')} />
      <button type="button" aria-label={pad ? 'Hide the calculator' : 'Show the calculator'} aria-expanded={pad} onClick={() => setPad(!pad)} className={cx('absolute right-1 top-1 grid h-10 w-10 place-items-center rounded-lg transition', pad ? 'bg-ink text-bg' : 'text-muted hover:text-ink')}><Calculator size={18} /></button></div>
    {sum && <p role="status" aria-label="Result" className={cx('mt-1.5 text-[13px]', 'error' in sum ? 'text-muted' : 'text-ink')}>{'error' in sum ? sum.error : <>{sum.text} = <b className="font-semibold tabular-nums">{fmt(sum.minor, currency)}</b>{sum.rounded && <span className="text-muted"> (rounded to the nearest paisa)</span>}</>}</p>}
    <AnimatePresence initial={false}>{pad && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden"><div className="mt-2 grid grid-cols-4 gap-1.5" role="group" aria-label="Calculator">{KEYS.map((k) => <button key={k} type="button" aria-label={WORD[k] ?? k} onClick={() => press(k)} className={cx('grid h-11 place-items-center rounded-xl text-[17px] font-medium transition active:scale-95', k === '=' ? 'bg-ink text-bg' : /[\d.]/.test(k) ? 'bg-surface-2 hover:bg-surface-3' : 'bg-accent/12 text-accent hover:bg-accent/20')}>{k === '⌫' ? <Delete size={18} /> : k}</button>)}</div></motion.div>}</AnimatePresence>
  </div>
}
