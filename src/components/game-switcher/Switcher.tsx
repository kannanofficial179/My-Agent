import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Dices } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { GAMES } from '@/games/registry'
import { listStats } from '@/db/games'
import { useApp } from '@/store/app'
import { cx } from '@/components/ui'

/** Quick game switcher in the top bar. Leaving a game unmounts it, which flushes its autosave. */
export function GameSwitcher() {
  const [open, setOpen] = useState(false)
  const [order, setOrder] = useState<Record<string, number>>({})
  const nav = useNavigate(); const loc = useLocation()
  const hidden = useApp((s) => s.settings.hiddenGames)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) void listStats().then((s) => setOrder(Object.fromEntries(s.map((x) => [x.gameId, x.lastAt])))) }, [open])
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', out); window.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', out); window.removeEventListener('keydown', esc) }
  }, [open])
  const list = GAMES.filter((g) => !hidden.includes(g.id)).sort((a, b) => (order[b.id] ?? 0) - (order[a.id] ?? 0))
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-label="Switch game" aria-expanded={open} className="grid h-10 w-10 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink"><Dices size={18} strokeWidth={1.75} /></button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} role="menu" aria-label="Games" className="glass glass-strong absolute right-0 top-12 z-40 w-72 rounded-2xl p-2">
            <div className="px-3 py-2 text-xs text-muted">Switch game — progress is saved automatically</div>
            <div className="max-h-[60vh] overflow-auto">
              {list.map((g) => { const active = loc.pathname === g.route; return (
                <button key={g.id} role="menuitem" onClick={() => { setOpen(false); nav(g.route) }} className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-surface-2', active && 'bg-surface-2 font-medium')}>
                  <g.icon size={17} strokeWidth={1.75} className="text-accent" />{g.name}
                </button>) })}
            </div>
            <button onClick={() => { setOpen(false); nav('/hub') }} className="mt-1 w-full rounded-xl px-3 py-2 text-left text-sm text-accent hover:bg-surface-2">All games…</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
