import { veil } from '@/privacy/notices'
import { useLock } from '@/privacy/store'
import { askConfirm } from './Dialogs'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Bell, CheckCheck, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { create } from 'zustand'
import { useApp, type Notice } from '@/store/app'
import { useChat } from '@/agent/ui/chatStore'
import { cx } from '@/components/ui'

/** One open/closed state for the list, so the bell, the Home tile and anything else open the same panel. */
const useNoticePanel = create<{ open: boolean }>(() => ({ open: false }))
export const openNotifications = () => useNoticePanel.setState({ open: true })
/** How many notifications have not been read. */
export const useUnreadCount = () => useApp((s) => s.notices.filter((n) => !n.read).length)

/** A round bell like the theme button in Settings: opens the same list and shows how many are unread. */
export function NotificationsButton() {
  const unread = useUnreadCount()
  return (
    <button type="button" onClick={openNotifications} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-muted transition hover:text-ink active:scale-95">
      <Bell size={18} strokeWidth={1.75} />
      {unread > 0 && <span data-testid="home-unread" className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-bg">{unread > 99 ? '99+' : unread}</span>}
    </button>
  )
}

/** Tapping a notification opens the place it is about. */
export function useOpenNotice() {
  const nav = useNavigate()
  return (n: Notice) => {
    if (n.assistant) { void useChat.getState().open(); return }
    if (n.to) nav(n.to, { state: n.focus ? { focus: n.focus, t: Date.now() } : undefined })
  }
}

const ago = (at: number, now: number) => {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })
}
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() }

/** The bell. Its badge counts only what has not been read; the list keeps older ones until you clear them. */
export function Notifications({ bell = true, panel = true }: { bell?: boolean; panel?: boolean } = {}) {
  const notices = useApp((s) => s.notices); const { markNoticeRead, markAllNoticesRead, removeNotice, clearNotices } = useApp.getState()
  const lock = useLock()
  const open = useNoticePanel((s) => s.open); const setOpen = (v: boolean | ((o: boolean) => boolean)) => useNoticePanel.setState((s) => ({ open: typeof v === 'function' ? v(s.open) : v }))
  useEffect(() => () => { if (panel) useNoticePanel.setState({ open: false }) }, [panel])   // the panel never outlives the component that draws it
  const [tab, setTab] = useState<'all' | 'unread'>('all'); const openNotice = useOpenNotice()
  const unread = notices.filter((n) => !n.read).length
  const [now, setNow] = useState(Date.now())
  useEffect(() => { if (!open || !panel) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 30000); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }; window.addEventListener('keydown', k); return () => { clearInterval(t); window.removeEventListener('keydown', k) } }, [open])
  const shown = useMemo(() => (tab === 'unread' ? notices.filter((n) => !n.read) : notices), [notices, tab])
  const today = startOfToday(); const groups = [{ label: 'Today', items: shown.filter((n) => n.at >= today) }, { label: 'Earlier', items: shown.filter((n) => n.at < today) }].filter((g) => g.items.length)
  return (
    <div className="relative">
      {bell && <button onClick={() => setOpen((o) => !o)} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={open} className="relative grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink">
        <Bell size={18} strokeWidth={1.75} />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-bg" data-testid="unread-count">{unread > 99 ? '99+' : unread}</span>}
      </button>}
      {panel && createPortal(<AnimatePresence>
        {open && (<>
          <div className="fixed inset-0 z-[89]" onClick={() => setOpen(false)} aria-hidden />
          <motion.div role="dialog" aria-label="Notifications" initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}
            className="glass glass-strong fixed inset-x-3 top-[calc(env(safe-area-inset-top)+56px)] z-[90] flex max-h-[min(560px,calc(100dvh-90px))] flex-col overflow-hidden rounded-3xl p-2 shadow-2xl sm:inset-x-auto sm:right-5 sm:w-[380px]">
            <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2">
              <h2 className="text-[15px] font-semibold">Notifications</h2>
              <div className="flex items-center gap-1 text-xs">
                <button className="flex items-center gap-1 rounded-full px-2.5 py-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-40" disabled={!unread} onClick={markAllNoticesRead}><CheckCheck size={14} />Mark all read</button>
                <button className="rounded-full px-2.5 py-1.5 text-muted hover:bg-surface-2 hover:text-bad disabled:opacity-40" disabled={!notices.length} onClick={() => { void askConfirm('Delete all notifications?', { body: 'This includes older ones.', yes: 'Delete all', danger: true }).then((ok) => { if (ok) clearNotices() }) }}>Clear all</button>
              </div>
            </div>
            <div role="tablist" aria-label="Filter" className="flex gap-1 px-3 pb-2">
              {([['all', `All · ${notices.length}`], ['unread', `Unread · ${unread}`]] as const).map(([v, label]) => <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={cx('rounded-full px-3 py-1.5 text-[12.5px] font-medium transition', tab === v ? 'bg-ink text-bg' : 'bg-surface-2 text-muted hover:text-ink')}>{label}</button>)}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
              {shown.length === 0 && <div className="px-4 py-10 text-center text-sm text-muted">{tab === 'unread' ? 'You’re all caught up. Switch to All to see older notifications.' : 'No notifications yet. They appear here for things you did and things that finish in the background.'}</div>}
              {groups.map((g) => (
                <section key={g.label} aria-label={g.label}>
                  <h3 className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{g.label}</h3>
                  <ul className="space-y-0.5">{g.items.map((raw) => {
                    const n = veil(raw, lock); const go = !!(n.to || n.assistant)
                    return (
                      <li key={n.id} className={cx('group flex items-start gap-2 rounded-2xl px-3 py-2.5 transition hover:bg-surface-2', !n.read && 'bg-accent/[0.07]')}>
                        <span aria-hidden className={cx('mt-[7px] h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-accent')} />
                        <button className={cx('min-w-0 flex-1 text-left', !go && 'cursor-default')} onClick={() => { markNoticeRead(n.id); if (go) { setOpen(false); openNotice(n) } }} aria-label={`${n.read ? '' : 'Unread: '}${n.title}`}>
                          <div className={cx('break-words text-[13.5px] leading-snug', n.read ? 'font-medium' : 'font-semibold')}>{n.title}</div>
                          {n.body && <div className="mt-0.5 break-words text-[12.5px] leading-snug text-muted">{n.body}</div>}
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted"><span>{ago(n.at, now)}</span>{go && <span className="text-accent">Open</span>}</div>
                        </button>
                        <div className="flex shrink-0 flex-col items-end gap-1 opacity-100 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                          <button onClick={() => removeNotice(n.id)} aria-label={`Delete ${n.title}`} className="rounded-full p-1 text-muted hover:text-ink"><X size={14} /></button>
                          <button onClick={() => markNoticeRead(n.id, !n.read)} className="rounded-full px-1.5 py-0.5 text-[11px] text-muted hover:text-ink">{n.read ? 'Unread' : 'Read'}</button>
                        </div>
                      </li>
                    )
                  })}</ul>
                </section>))}
            </div>
          </motion.div>
        </>)}
      </AnimatePresence>, document.body)}
    </div>
  )
}
