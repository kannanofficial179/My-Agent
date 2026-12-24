/** What the browser shows when there is no website frame: start page, results, reading view, refusals and the saved lists. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BookOpen, Bookmark, Clock, ExternalLink, Loader2, Search, Trash2, X } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { interests } from '@/adaptive/adapt'
import { useLearning } from '@/adaptive/store'
import { useChat } from '@/agent/ui/chatStore'
import { useControl } from '@/control/store'
import { cached, cachedHits, entryOf, go, open, openOutside, reload, removeSaved, search, setForm, setView, useBrowser } from '../store'
import type { Saved, Tab } from '../types'
import { hostOf } from '../url'

const row = 'flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition hover:bg-surface-2'
const Letter = ({ url }: { url: string }) => <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-[14px] font-semibold uppercase text-accent">{hostOf(url)[0] ?? '·'}</span>
/** Every way out of Hobbay says that it is one. */
export function OutsideButton({ url, primary }: { url: string; primary?: boolean }) {
  return <Button variant={primary ? 'gold' : 'soft'} icon={<ExternalLink size={16} />} title="This leaves Hobbay. Bobo can’t see the page there." onClick={() => openOutside(url)}>Open in system browser</Button>
}
export const Scroller = ({ children, busy }: { children: ReactNode; busy?: boolean }) => <div data-browser-scroll aria-busy={busy} className="absolute inset-0 overflow-auto overscroll-contain"><div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">{children}</div></div>
export function Center({ children, role }: { children: ReactNode; role?: string }) { return <div role={role} className="absolute inset-0 grid place-items-center overflow-auto p-6"><div className="max-w-md space-y-4 text-center text-[14px] leading-relaxed">{children}</div></div> }

export function StartPage() {
  const { bookmarks, history, prefs } = useBrowser(), [q, setQ] = useState(''), learned = useLearning((s) => s.preferences), topics = learned.length ? interests().slice(0, 4) : []
  const recent = history.filter((h, i, a) => a.findIndex((x) => hostOf(x.url) === hostOf(h.url)) === i).slice(0, 6)
  return (
    <Scroller>
      <div className="pt-[6vh]">
        <h1 className="text-center text-[28px] font-semibold tracking-tight">Where to?</h1>
        <form className="mt-5 flex h-14 items-center gap-3 rounded-full border border-line bg-surface px-5 shadow-sm focus-within:border-accent" onSubmit={(e) => { e.preventDefault(); go(q) }}>
          <Search size={19} className="shrink-0 text-muted" aria-hidden /><input aria-label="Search or type an address" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or type an address" autoCapitalize="none" spellCheck={false} className="min-w-0 flex-1 bg-transparent text-[16px] outline-none" />
        </form>
        {prefs.search === 'duckduckgo' && <p className="mt-2 text-center text-[12.5px] text-muted">Searches open in your system browser. You can change that in Settings.</p>}
        {topics.length > 0 && <div className="mt-5 flex flex-wrap justify-center gap-2" aria-label="Topics you like">{topics.map((t) => <Button key={t} size="sm" onClick={() => search(t)}>{t}</Button>)}</div>}
        {bookmarks.length > 0 && <section className="mt-9"><h2 className="mb-1.5 px-3 text-[13px] font-medium text-muted">Bookmarks</h2><div className="grid sm:grid-cols-2">{bookmarks.slice(0, 8).map((b) => <button key={b.id} className={row} onClick={() => open(b.url, b.title)}><Letter url={b.url} /><span className="min-w-0"><span className="block truncate text-[14px] font-medium">{b.title}</span><span className="block truncate text-[12px] text-muted">{hostOf(b.url)}</span></span></button>)}</div></section>}
        {recent.length > 0 && <section className="mt-7"><h2 className="mb-1.5 px-3 text-[13px] font-medium text-muted">Recent</h2><div className="grid sm:grid-cols-2">{recent.map((h) => <button key={h.id} className={row} onClick={() => open(h.url, h.title)}><Letter url={h.url} /><span className="min-w-0"><span className="block truncate text-[14px] font-medium">{h.title}</span><span className="block truncate text-[12px] text-muted">{hostOf(h.url)}</span></span></button>)}</div></section>}
        {!bookmarks.length && !recent.length && <p className="mx-auto mt-8 max-w-md text-center text-[13.5px] leading-relaxed text-muted">Sites that allow it open right here. Others, such as YouTube’s and Google’s front pages, don’t let any app show them, so Hobbay offers a reading view or your system browser instead.</p>}
      </div>
    </Scroller>
  )
}

export function Results({ tab }: { tab: Tab }) {
  const q = entryOf(tab).url, list = cachedHits(q)
  if (tab.state === 'error') return <Center role="alert"><p>{tab.message}</p><div className="flex flex-wrap justify-center gap-2"><Button onClick={reload}>Try again</Button><OutsideButton url={`https://duckduckgo.com/?q=${encodeURIComponent(q)}`} /></div></Center>
  if (!list) return tab.state === 'stopped' ? <Center><p>The search was stopped.</p><Button onClick={reload}>Search again</Button></Center> : <Busy what={`Searching for “${q}”`} />
  return (
    <Scroller>
      <h1 className="text-[20px] font-semibold tracking-tight">{q}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-2"><Button size="sm" onClick={() => search(q, 'bing')}>All results on Bing</Button><Button size="sm" onClick={() => search(q, 'google')}>On Google</Button></div>
      <p className="mt-2 text-[12.5px] text-muted">This is a short list that Bobo can read, not the whole web.</p>
      <ol className="mt-4 space-y-1" data-testid="browser-results">{list.map((h) => <li key={h.url}><button className="block w-full rounded-2xl px-3 py-3 text-left transition hover:bg-surface-2" onClick={() => open(h.url, h.title)}><span className="block truncate text-[12.5px] text-muted">{hostOf(h.url)}</span><span className="block text-[16px] font-medium text-accent">{h.title}</span>{h.snippet && <span className="mt-0.5 line-clamp-2 block text-[13.5px] leading-snug text-muted">{h.snippet}</span>}</button></li>)}</ol>
      {!list.length && <p className="mt-4 text-[14px] text-muted">Nothing was found.</p>}
      <div className="mt-6"><OutsideButton url={`https://duckduckgo.com/?q=${encodeURIComponent(q)}`} /></div>
    </Scroller>
  )
}

export function Reading({ tab }: { tab: Tab }) {
  const e = entryOf(tab), c = cached(e.url)
  if (tab.state === 'error') return <Center role="alert"><p>{tab.message}</p><div className="flex flex-wrap justify-center gap-2"><Button onClick={reload}>Try again</Button><OutsideButton url={e.url} /></div></Center>
  if (!c) return tab.state === 'stopped' ? <Center><p>Loading was stopped.</p><Button onClick={reload}>Load again</Button></Center> : <Busy what={`Reading ${hostOf(e.url)}`} />
  return (
    <Scroller>
      <article data-testid="browser-reading" className="text-[16.5px] leading-[1.75]">
        <p className="text-[13px] text-muted">{hostOf(e.url)}, text only</p><h1 className="mb-5 mt-1 text-[26px] font-semibold leading-tight tracking-tight">{c.title}</h1>
        {c.blocks.filter((b) => b.text !== c.title).map((b, i) => (b.h ? <h2 key={i} className={b.h <= 2 ? 'mb-2 mt-8 text-[20px] font-semibold leading-snug' : 'mb-1.5 mt-6 text-[17px] font-semibold leading-snug'}>{b.text}</h2> : <p key={i} className="mb-4 break-words">{b.text}</p>))}
        {!c.blocks.length && <p className="text-muted">This page has no readable text. It may be built by scripts or need a sign-in.</p>}
      </article>
      {c.links.length > 0 && <details className="mt-8 border-t border-line pt-4 text-[14px]"><summary className="min-h-9 cursor-pointer font-medium">Links on this page ({c.links.length})</summary><ol className="mt-2 list-decimal space-y-1 pl-6">{c.links.map((l, i) => <li key={i}><button className="min-h-9 text-left text-accent hover:underline" onClick={() => open(l.url, l.text)}>{l.text}</button></li>)}</ol></details>}
    </Scroller>
  )
}
export function Blocked({ tab }: { tab: Tab }) {
  const e = entryOf(tab), h = hostOf(e.url)
  return <Center><h1 className="text-[20px] font-semibold tracking-tight">{h} can’t be shown here</h1><p className="text-muted" data-testid="browser-blocked">This site tells browsers not to show it inside other apps, and Hobbay respects that. You can read its text here if the page is public, or open the real site in your system browser. That leaves Hobbay, and Bobo can’t see or help with the page there.</p><div className="flex flex-wrap justify-center gap-2"><OutsideButton url={e.url} primary /><Button icon={<BookOpen size={16} />} onClick={() => setView('read')}>Reading view</Button></div></Center>
}
export const Busy = ({ what }: { what: string }) => <Center role="status"><Loader2 size={24} className="mx-auto animate-spin text-accent motion-reduce:animate-none" aria-hidden /><p className="text-muted">{what}…</p></Center>

/** The prepared answers, next to the page they are for. */
export function FormHelper() {
  const f = useBrowser((s) => s.form), [copied, setCopied] = useState(''), busy = useControl((s) => s.session === 'running'), shown = useRef<object | null>(null)
  // on a phone the chat would lie over the answers, so it steps aside once they are ready
  useEffect(() => { if (!f) { shown.current = null; return } if (busy || shown.current === f.form || !window.matchMedia?.('(max-width: 639px)').matches) return; const t = setTimeout(() => { shown.current = f.form; useChat.getState().setView('closed') }, 1800); return () => clearTimeout(t) }, [f, busy])
  if (!f) return null
  const put = (name: string, v: string) => setForm({ ...f, values: { ...f.values, [name]: v } }), copy = (name: string) => void navigator.clipboard?.writeText(f.values[name] ?? '').then(() => setCopied(name), () => setCopied(''))
  return (
    <section aria-label="Form answers" data-testid="browser-form" className="flex max-h-[42%] flex-col border-t border-line bg-bg">
      <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-3"><div><h2 className="text-[14px] font-semibold">Answers for this form</h2><p className="text-[12px] text-muted">Copy each into the page, then press Submit there yourself. These boxes are not saved.</p></div><button className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-surface-2" aria-label="Close form answers" onClick={() => setForm(null)}><X size={16} /></button></div>
      <ul className="overflow-auto px-4 pb-3">{f.form.fields.map((x) => <li key={x.name} className="flex items-end gap-2 py-1.5"><label className="min-w-0 flex-1 text-[12px] text-muted">{x.label}<input value={f.values[x.name] ?? ''} onChange={(e) => put(x.name, e.target.value)} className="mt-0.5 block h-10 w-full rounded-xl border border-line bg-surface px-3 text-[14px] text-ink outline-none focus:border-accent" /></label><Button size="sm" className="!h-10" disabled={!f.values[x.name]} onClick={() => copy(x.name)}>{copied === x.name ? 'Copied' : 'Copy'}</Button></li>)}</ul>
    </section>
  )
}

const LISTS = { bookmarks: { title: 'Bookmarks', key: 'bookmarks', icon: Bookmark, none: 'No bookmarks yet. Press the star beside the address to keep a page.' }, history: { title: 'History', key: 'history', icon: Clock, none: 'No history. Pages you open appear here, unless history is switched off.' }, reading: { title: 'Reading list', key: 'reading', icon: BookOpen, none: 'Nothing saved to read later.' } } as const
export type PanelId = keyof typeof LISTS
export function SavedPanel({ id, onClose }: { id: PanelId | null; onClose: () => void }) {
  const state = useBrowser(), [q, setQ] = useState(''), l = id && LISTS[id]; if (!l) return null
  const all: Saved[] = state[l.key], list = all.filter((x) => `${x.title} ${x.url}`.toLowerCase().includes(q.toLowerCase())).slice(0, 100)
  return (
    <Modal open wide onClose={onClose} title={l.title}>
      {all.length > 6 && <label className="mb-3 flex h-11 items-center gap-2 rounded-full bg-surface-2 px-4"><Search size={16} className="text-muted" aria-hidden /><input aria-label={`Search ${l.title.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[14px] outline-none" />{q && <button aria-label="Clear" onClick={() => setQ('')}><X size={15} /></button>}</label>}
      {list.length ? <ul>{list.map((x) => <li key={x.id} className="flex items-center"><button className={`${row} min-w-0 flex-1`} onClick={() => { open(x.url, x.title); if (id === 'reading') setView('read'); onClose() }}><Letter url={x.url} /><span className="min-w-0"><span className="block truncate text-[14px] font-medium">{x.title}</span><span className="block truncate text-[12px] text-muted">{hostOf(x.url)}, {new Date(x.at).toLocaleDateString()}</span></span></button><button className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink" aria-label={`Remove ${x.title}`} onClick={() => removeSaved(x)}><Trash2 size={16} /></button></li>)}</ul> : <p className="py-6 text-center text-[14px] text-muted">{all.length ? 'Nothing matches.' : l.none}</p>}
    </Modal>
  )
}
