import { useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Bell } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useApp, type Notice } from '@/store/app'
import { useChat } from '@/agent/ui/chatStore'

/** Tapping a notification opens the place it is about. */
export function useOpenNotice() {
  const nav = useNavigate()
  return (n: Notice) => {
    if (n.assistant) { void useChat.getState().open(); return }
    if (n.to) nav(n.to, { state: n.focus ? { focus: n.focus, t: Date.now() } : undefined })
  }
}

export function Notifications() {
  const { notices, clearNotices } = useApp()
  const [open, setOpen] = useState(false); const openNotice = useOpenNotice()
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label="Notifications" aria-expanded={open} className="relative grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink">
        <Bell size={18} strokeWidth={1.75} />{notices.length > 0 && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[var(--c-focus)]" />}
      </button>
      {createPortal(<AnimatePresence>
        {open && (<>
          <div className="fixed inset-0 z-[89]" onClick={() => setOpen(false)} aria-hidden />
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="glass glass-strong fixed inset-x-4 top-[calc(env(safe-area-inset-top)+72px)] z-[90] mx-auto w-auto max-w-sm rounded-2xl p-2">
            <div className="flex items-center justify-between px-3 py-2 text-xs text-muted"><span>Notifications</span>{notices.length > 0 && <button className="hover:text-ink" onClick={clearNotices}>Clear</button>}</div>
            <div className="max-h-80 overflow-auto">
              {notices.length === 0 && <div className="p-4 text-center text-sm text-muted">Nothing new. Notifications only appear for things you did.</div>}
              {notices.map((n) => {
                const go = !!(n.to || n.assistant)
                return <button key={n.id} disabled={!go} onClick={() => { setOpen(false); openNotice(n) }} className={'block w-full rounded-xl px-3 py-2 text-left text-sm ' + (go ? 'hover:bg-surface-2' : 'cursor-default')}><div className="font-medium">{n.title}</div>{n.body && <div className="text-xs text-muted">{n.body}</div>}{go && <div className="mt-0.5 text-[11px] text-accent">Tap to open</div>}</button>
              })}
            </div>
          </motion.div>
        </>)}
      </AnimatePresence>, document.body)}
    </div>
  )
}
