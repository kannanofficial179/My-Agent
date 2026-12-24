/** The in-app browser: public pages as clean text and links. It is honest about being a reader, not Chrome. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Globe, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui'
import { fieldClass } from '@/settings/kit'
import { siteOf } from '@/control/browser/intent'
import { readerBackend, readerOpen, readerSearch, readerStep, useReader } from '@/control/browser/reader'
import { useResearchPrefs } from '@/research/prefs'

export default function BrowserPage() {
  const { stack, at, busy } = useReader(), page = stack[at], prefs = useResearchPrefs()
  const [text, setText] = useState(''), [error, setError] = useState('')
  const go = async (work: () => Promise<unknown>) => { setError(''); try { await work(); window.scrollTo({ top: 0 }) } catch (e) { setError(e instanceof Error ? e.message : 'That page could not be opened.') } }
  const submit = () => { const q = text.trim(); if (!q) return; const site = siteOf(q); void go(() => (site ? readerOpen(site.url) : readerSearch(q))) }
  const icon = 'grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 transition hover:bg-surface-3 disabled:opacity-40'
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 pb-32">
      <header><h1 className="text-[26px] font-semibold tracking-tight">In-app browser</h1><p className="mt-1 text-[14px] text-muted">Reads public pages as text. It has no sign-ins and cannot press buttons or fill forms; for that, connect <Link className="font-medium text-accent underline" to="/settings?s=control">Chrome</Link>.</p></header>
      {!prefs.prefs.enabled && <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-[14px]"><span className="min-w-0 flex-1">Web research is off. Turning it on lets Hobbay’s server fetch the pages and searches you ask for.</span><Button variant="primary" onClick={() => prefs.set({ enabled: true })}>Turn on</Button></div>}
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <button type="button" className={icon} aria-label="Back" disabled={at <= 0} onClick={() => readerStep(-1)}><ArrowLeft size={18} /></button>
        <button type="button" className={icon} aria-label="Forward" disabled={at >= stack.length - 1} onClick={() => readerStep(1)}><ArrowRight size={18} /></button>
        <button type="button" className={icon} aria-label="Reload" disabled={!page || busy} onClick={() => void go(() => readerBackend.act('nav', { what: 'reload' }, new AbortController().signal))}><RotateCw size={17} /></button>
        <input aria-label="Address or search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Address or search words" inputMode="search" className={`${fieldClass} !w-auto min-w-[10rem] flex-1`} />
        <Button type="submit" variant="primary" disabled={busy || !prefs.prefs.enabled}>{busy ? 'Opening…' : 'Go'}</Button>
      </form>
      {error && <p role="alert" className="rounded-2xl bg-red-500/10 px-4 py-3 text-[14px] text-red-700 dark:text-red-300">{error}</p>}
      {page ? (
        <article className="card p-5" aria-busy={busy}>
          <h2 className="text-[20px] font-semibold leading-snug">{page.title}</h2>
          {!page.url.startsWith('search:') && <a href={page.url} target="_blank" rel="noreferrer noopener" className="mt-1 block truncate text-[13px] text-accent underline">{page.url}</a>}
          <div className="mt-4 space-y-3 text-[15px] leading-relaxed">{page.nodes.map((n, i) => n.t === 'link'
            ? <button key={i} className="block min-h-9 max-w-full truncate text-left font-medium text-accent hover:underline" onClick={() => void go(() => readerOpen(n.u!))}>{n.n}</button>
            : <p key={i} className="break-words">{n.n}</p>)}</div>
        </article>
      ) : <div className="card grid place-items-center gap-3 p-10 text-center text-[14px] text-muted"><Globe size={28} aria-hidden />Type an address or something to search for, or ask Bobo to open a page.</div>}
    </div>
  )
}
