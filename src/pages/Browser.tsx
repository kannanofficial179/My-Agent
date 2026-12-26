/** Hobbay's browser. Websites that allow it run here in a frame; for the rest there is a reading view and an honest way out. */
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Loader } from '@/components/Loader'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BookOpen, Bookmark, Bot, Clock, ExternalLink, GitCompare, Globe, House, ListChecks, MoreHorizontal, Pause, Play, Plus, RotateCw, Settings2, Sparkles, Star, X, type LucideIcon, Scaling } from 'lucide-react'
import { browserShown, pauseLearning, useLearning } from '@/adaptive/store'
import { useChat } from '@/agent/ui/chatStore'
import { Button, Modal, cx } from '@/components/ui'
import { provider } from '@/browser/provider'
import { loadSafety, pauseAnalysis, resumeBobo, useSafety } from '@/browser/safety'
import { closeTab, entryOf, frameLoaded, go, home, isSaved, loadBrowser, newTab, openOutside, reload, rest, save, setView, step, stopLoading, switchTab, useBrowser, wake, fitOf, toggleFit } from '@/browser/store'
import type { Tab } from '@/browser/types'
import { previewFault } from '@/browser/preview'
import { EmergencyButton } from '@/browser/ui/EmergencyButton'
import { Blocked, Busy, Center, FormHelper, OutsideButton, Reading, Results, SavedPanel, StartPage, type PanelId } from '@/browser/ui/parts'
import { hostOf } from '@/browser/url'
import { useLive } from '@/browser/live/client'
import { AgentPanel, Downloads, LiveButton, LiveLost, ResultsPanel, ViewSwitch, useLiveStart, type Layout } from '@/browser/live/Workspace'

const icon = 'grid size-10 shrink-0 place-items-center rounded-full text-ink transition hover:bg-surface-2 disabled:opacity-35 disabled:hover:bg-transparent'
const LOADING = ['checking', 'loading', 'slow']
/** Ask in the ordinary chat, where the answer and any follow-up belong. */
const ask = (text: string) => { useChat.getState().setView('panel'); void useChat.getState().send(text) }

function Address({ tab }: { tab: Tab }) {
  const e = entryOf(tab), shown = e.kind === 'home' ? '' : e.url, [text, setText] = useState(shown), [editing, setEditing] = useState(false), ref = useRef<HTMLInputElement>(null), busy = LOADING.includes(tab.state)
  useEffect(() => { if (!editing) setText(shown) }, [shown, editing, tab.id])
  const saved = useBrowser((s) => e.kind === 'page' && s.bookmarks.length >= 0 && isSaved('bookmark', e.url))
  return (
    <form className="flex h-11 min-w-0 flex-1 items-center gap-1 rounded-full border border-line bg-surface pl-4 pr-1 transition focus-within:border-accent" onSubmit={(ev) => { ev.preventDefault(); ref.current?.blur(); go(text) }}>
      <input ref={ref} aria-label="Address or search" value={editing ? text : e.kind === 'page' ? shown.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '') : text} onFocus={(ev) => { setEditing(true); setText(shown); const el = ev.target; requestAnimationFrame(() => { if (document.activeElement === el) el.select() }) }} onBlur={() => setEditing(false)} onChange={(ev) => setText(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Escape') { setText(shown); ref.current?.blur() } }}
        placeholder="Search or type an address" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" className="min-w-0 flex-1 truncate bg-transparent text-[14.5px] outline-none" />
      {e.kind === 'page' && <button type="button" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-surface-2" aria-label={saved ? 'Remove bookmark' : 'Bookmark this page'} aria-pressed={saved} onClick={() => save('bookmark', !saved)}><Star size={17} className={saved ? 'fill-accent text-accent' : 'text-muted'} /></button>}
      {e.kind !== 'home' && (busy ? <button type="button" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-surface-2" aria-label="Stop loading" onClick={stopLoading}><X size={17} /></button> : <button type="button" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-surface-2" aria-label="Reload" onClick={reload}><RotateCw size={16} /></button>)}
    </form>
  )
}

function Menu({ label, trigger, children, className }: { label: string; trigger: ReactNode; children: (close: () => void) => ReactNode; className?: string }) {
  const [on, setOn] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!on) return; const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOn(false) }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOn(false) }, away = () => setOn(false); document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc); window.addEventListener('blur', away); return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); window.removeEventListener('blur', away) } }, [on])
  return <div ref={box} className={cx('relative', className)}><button type="button" className={icon} aria-label={label} aria-expanded={on} onClick={() => setOn(!on)}>{trigger}</button>{on && <div className="absolute right-0 top-12 z-40 max-h-[min(70dvh,560px)] w-72 overflow-auto rounded-3xl border border-line bg-bg p-2 shadow-xl" role="group" aria-label={label}>{children(() => setOn(false))}</div>}</div>
}
function Item({ icon: I, children, onClick, hint, disabled, className }: { icon: LucideIcon; children: ReactNode; onClick: () => void; hint?: string; disabled?: boolean; className?: string }) {
  return <button type="button" disabled={disabled} onClick={onClick} className={cx('flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-[14px] transition hover:bg-surface-2 disabled:opacity-40', className)}><I size={17} strokeWidth={1.8} className="shrink-0 text-accent" /><span className="min-w-0"><span className="block">{children}</span>{hint && <span className="block text-[12px] leading-snug text-muted">{hint}</span>}</span></button>
}
const Line = () => <div className="mx-3 my-1.5 border-t border-line" />

function Tabs({ tabs, active }: { tabs: Tab[]; active: string }) {
  return (
    <div className="hidden items-center gap-1 overflow-x-auto sm:flex" role="tablist" aria-label="Tabs">
      {tabs.map((t) => { const e = entryOf(t), on = t.id === active; return (
        <div key={t.id} className={cx('group flex h-9 min-w-0 max-w-[210px] flex-[1_1_120px] items-center rounded-full pl-3.5 pr-1 text-[13px] transition', on ? 'bg-surface-2 font-medium' : 'text-muted hover:bg-surface-2/60')}>
          <button role="tab" aria-selected={on} className="flex h-full min-w-0 flex-1 items-center gap-2 text-left" onClick={() => switchTab(t.id)} onAuxClick={(ev) => { if (ev.button === 1) closeTab(t.id) }}>{['checking', 'loading'].includes(t.state) && <Loader size={13} />}<span className="truncate">{e.title}</span></button>
          <button className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-surface-3" aria-label={`Close ${e.title}`} onClick={() => closeTab(t.id)}><X size={13} /></button>
        </div>) })}
      <button className={cx(icon, '!size-9')} aria-label="New tab" onClick={() => newTab()}><Plus size={17} /></button>
    </div>
  )
}

/** Only ever appears inside Chrome's phone preview on a computer. */
function PreviewNotice() {
  const [fault, setFault] = useState(false)
  useEffect(() => { let on = true; const look = () => void previewFault().then((v) => { if (on) setFault(v) }); look(); window.addEventListener('resize', look); return () => { on = false; window.removeEventListener('resize', look) } }, [])
  return fault ? <p role="status" data-testid="browser-preview" className="border-b border-line bg-surface-2 px-4 py-2.5 text-[13px]">Chrome’s phone preview draws websites too small. The fault is in the preview, not on real phones. Press Ctrl+Shift+M to leave it, then make the window narrow instead.</p> : null
}

export default function BrowserPage() {
  const { loaded, tabs, active, alive, prefs, note } = useBrowser(), safety = useSafety(), session = useLearning((s) => (s.session?.source === 'browser' ? s.session : null)), nav = useNavigate()
  const [params, setParams] = useSearchParams(), [panel, setPanel] = useState<PanelId | null>(null), [sheet, setSheet] = useState(false)
  const live = useLive((s) => s.state), [layout, setLayout] = useState<Layout>('page'); useLiveStart(setLayout)
  const engine = provider(), Surface = useMemo(() => lazy(engine.surface), [engine])
  useEffect(() => { let on = true; void Promise.all([loadBrowser(), loadSafety()]).then(() => { if (!on) return; wake(); void browserShown(true) }); return () => { on = false; rest(); void browserShown(false) } }, [])
  useEffect(() => { if (loaded) wake() }, [loaded, active])
  useEffect(() => { const s = params.get('show'); if (s === 'bookmarks' || s === 'history' || s === 'reading') { setPanel(s); setParams({}, { replace: true }) } }, [params, setParams])
  const tab = tabs.find((t) => t.id === active)
  if (!loaded || !tab) return <div className="relative h-[60dvh]"><Busy what="Opening the browser" /></div>
  const e = entryOf(tab), page = e.kind === 'page', frame = page && tab.view === 'page', can = { back: tab.moved || tab.at > 0, forward: tab.at < tab.entries.length - 1 }
  const framed = tabs.filter((t) => alive.includes(t.id) && entryOf(t).kind === 'page' && t.view === 'page' && ['loading', 'ready', 'slow'].includes(t.state))
  const bar = (body: ReactNode, action?: ReactNode, test?: string) => <div role="status" data-testid={test} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-surface-2 px-4 py-2 text-[13px]"><span className="min-w-0 flex-1 basis-52">{body}</span>{action}</div>
  return (
    <div data-testid="browser" className="flex h-[calc(100dvh-92px-var(--dock)-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col gap-2 lg:h-[calc(100dvh-16px-var(--dock))]">
      <Tabs tabs={tabs} active={active} />
      <div className="flex items-center gap-0.5 sm:gap-1">
        <button className={icon} aria-label="Back" disabled={!can.back} onClick={() => step(-1)}><ArrowLeft size={19} /></button>
        <button className={cx(icon, 'max-sm:hidden')} aria-label="Forward" disabled={!can.forward} onClick={() => step(1)}><ArrowRight size={19} /></button>
        <button className={cx(icon, 'max-sm:hidden')} aria-label="Home" onClick={home}><House size={18} /></button>
        <Address tab={tab} />
        <LiveButton />
        {session && <button className={icon} data-testid="browser-learning" aria-label={session.status === 'paused' ? 'Learning is paused. Resume' : 'Bobo is learning from your browsing. Pause'} title={session.status === 'paused' ? 'Learning is paused' : 'Learning from your browsing'} onClick={() => void pauseLearning(session.status !== 'paused')}>{session.status === 'paused' ? <Play size={16} /> : <Sparkles size={17} className="text-accent" />}</button>}
        <Menu label="Bobo" trigger={<Bot size={19} />}>{(close) => { const off = safety.bobo !== 'ready' || safety.analysisPaused || e.kind === 'home', say = (t: string) => () => { close(); ask(t) }; return <>
          <Item icon={Globe} disabled={off || !page} hint="Page by page, while you watch" onClick={say('Analyse the full website')}>Analyse the whole site</Item><Item icon={ListChecks} disabled={off} onClick={say('Summarize this page')}>Summarize</Item><Item icon={Sparkles} disabled={off} onClick={say('Find the key information on this page')}>Key points</Item><Item icon={BookOpen} disabled={off} onClick={say('Explain this page')}>Explain</Item><Item icon={GitCompare} disabled={off || e.kind !== 'search' && tabs.filter((t) => entryOf(t).kind === 'page').length < 2} onClick={say('Compare the open tabs')}>{e.kind === 'search' ? 'Compare the top results' : 'Compare open tabs'}</Item><Item icon={Bot} onClick={() => { close(); useChat.getState().setView('panel') }}>Ask something else</Item>
          <Line />{safety.bobo === 'ready' ? <><Item icon={safety.analysisPaused ? Play : Pause} hint={safety.analysisPaused ? undefined : 'Bobo can open pages but not read them'} onClick={() => pauseAnalysis(!safety.analysisPaused)}>{safety.analysisPaused ? 'Resume page analysis' : 'Pause page analysis'}</Item><div className="p-2"><EmergencyButton /></div></> : <Item icon={Play} onClick={() => { resumeBobo(); close() }}>{safety.bobo === 'stopped' ? 'Resume Bobo' : 'Let Bobo use the browser'}</Item>}
        </> }}</Menu>
        <button className={cx(icon, 'sm:hidden')} aria-label={`Tabs, ${tabs.length} open`} onClick={() => setSheet(true)}><span className="grid h-[22px] min-w-[22px] place-items-center rounded-[7px] border-[1.7px] border-current px-1 text-[11px] font-semibold leading-none">{tabs.length}</span></button>
        <Menu label="Browser menu" trigger={<MoreHorizontal size={19} />}>{(close) => { const then = (f: () => unknown) => () => { close(); f() }; return <>
          <Item icon={ArrowRight} className="sm:hidden" disabled={!can.forward} onClick={then(() => step(1))}>Forward</Item><Item icon={House} className="sm:hidden" onClick={then(home)}>Home</Item><Item icon={Plus} onClick={then(() => newTab())}>New tab</Item><Line />
          {page && <><Item icon={tab.view === 'read' ? Globe : BookOpen} onClick={then(() => setView(tab.view === 'read' ? 'page' : 'read'))}>{tab.view === 'read' ? 'Show the website' : 'Reading view'}</Item>{tab.view === 'page' && <Item icon={Scaling} hint={fitOf(tab) ? undefined : 'Shows the whole width if a site is cut off'} onClick={then(toggleFit)}>{fitOf(tab) ? 'Show at full size' : 'Fit to screen'}</Item>}<Item icon={BookOpen} disabled={isSaved('reading', e.url)} onClick={then(() => save('reading'))}>{isSaved('reading', e.url) ? 'In your reading list' : 'Save to reading list'}</Item><Item icon={ExternalLink} hint="Leaves Hobbay. Bobo can’t see it there." onClick={then(() => openOutside(e.url))}>Open in system browser</Item><Line /></>}
          <Item icon={Bookmark} onClick={then(() => setPanel('bookmarks'))}>Bookmarks</Item><Item icon={Clock} onClick={then(() => setPanel('history'))}>History</Item><Item icon={BookOpen} onClick={then(() => setPanel('reading'))}>Reading list</Item><Line /><Item icon={Settings2} onClick={then(() => nav('/settings?s=browser'))}>Browser settings</Item>
        </> }}</Menu>
      </div>
      {(live === 'on' || live === 'lost') && <ViewSwitch value={layout} onChange={setLayout} />}
      <div className="flex min-h-0 flex-1 gap-2 max-md:flex-col">
      <div className={cx('flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[22px] border border-line bg-surface', layout === 'results' && 'hidden')}>
        <LiveLost /><Downloads />
        {safety.bobo !== 'ready' && bar(safety.bobo === 'stopped' ? 'Bobo is stopped. Your pages are untouched.' : 'Bobo can’t use the browser. It still works for you.', <Button size="sm" onClick={resumeBobo}>{safety.bobo === 'stopped' ? 'Resume Bobo' : 'Allow Bobo'}</Button>, 'browser-stopped')}
        {frame && <PreviewNotice />}
        {note && bar(note, <Button size="sm" variant="ghost" onClick={() => useBrowser.setState({ note: null })}>Dismiss</Button>)}
        {frame && tab.moved && bar('You followed a link inside this site. Its new address is hidden from Hobbay, so Bobo and bookmarks still use the page you opened. If it stays blank, that site doesn’t allow being shown here.', undefined, 'browser-moved')}
        {frame && tab.state === 'slow' && bar(`${hostOf(e.url)} is taking a long time.`, <span className="flex gap-2"><Button size="sm" onClick={() => setView('read')}>Reading view</Button><Button size="sm" onClick={() => openOutside(e.url)}>System browser</Button></span>)}
        {frame && tab.state === 'ready' && tab.frame === 'unknown' && !tab.moved && bar('If this stays blank, the site doesn’t allow being shown here.', <Button size="sm" onClick={() => openOutside(e.url)}>System browser</Button>)}
        <div className="relative min-h-0 flex-1">
          <Suspense fallback={<Busy what="Opening" />}>{(engine.live ? framed.filter((t) => t.id === active) : framed).map((t) => <Surface key={engine.live ? t.id : `${t.id}:${t.load}`} tab={t} url={entryOf(t).url} hidden={t.id !== active} prefs={prefs} onLoad={() => frameLoaded(t.id)} />)}</Suspense>
          {e.kind === 'home' ? <StartPage key={tab.id} /> : e.kind === 'search' ? <Results tab={tab} /> : tab.view === 'read' ? <Reading tab={tab} /> : tab.state === 'blocked' ? <Blocked tab={tab} />
            : tab.state === 'error' ? <Center role="alert"><p>{tab.message}</p><div className="flex flex-wrap justify-center gap-2"><Button onClick={reload}>Try again</Button><OutsideButton url={e.url} /></div></Center>
              : tab.state === 'stopped' ? <Center><p>Loading was stopped.</p><Button onClick={reload}>Load again</Button></Center> : tab.state === 'checking' || tab.state === 'idle' ? <Busy what={`Checking ${hostOf(e.url)}`} /> : null}
          {frame && tab.state === 'loading' && <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-accent/15" role="progressbar" aria-label="Loading"><span className="block h-full w-1/3 animate-pulse bg-accent" /></div>}
        </div>
        <FormHelper />
      </div>
      {layout === 'both' && <AgentPanel onResults={() => setLayout('results')} />}{layout === 'results' && <ResultsPanel onOpen={() => setLayout('page')} />}
      </div>
      <SavedPanel id={panel} onClose={() => setPanel(null)} />
      <Modal open={sheet} onClose={() => setSheet(false)} title="Tabs">
        <ul className="space-y-1.5">{tabs.map((t) => { const x = entryOf(t); return <li key={t.id} className={cx('flex items-center rounded-2xl', t.id === active ? 'bg-surface-2' : '')}><button className="min-h-14 min-w-0 flex-1 px-4 py-2 text-left" aria-current={t.id === active} onClick={() => { switchTab(t.id); setSheet(false) }}><span className="block truncate text-[14.5px] font-medium">{x.title}</span><span className="block truncate text-[12px] text-muted">{x.kind === 'page' ? hostOf(x.url) : x.kind === 'search' ? 'Search' : 'Start page'}</span></button><button className="grid size-12 shrink-0 place-items-center text-muted" aria-label={`Close ${x.title}`} onClick={() => closeTab(t.id)}><X size={17} /></button></li> })}</ul>
        <Button className="mt-4 w-full" variant="gold" icon={<Plus size={16} />} onClick={() => { newTab(); setSheet(false) }}>New tab</Button>
      </Modal>
    </div>
  )
}
