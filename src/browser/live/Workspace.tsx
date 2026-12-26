/** Around the live page: turning it on, what Bobo is doing, and what it found. Everything shown is read from the task's own record. */
import { useEffect, useState } from 'react'
import { Loader } from '@/components/Loader'
import { AlertTriangle, Check, Circle, Columns2, ExternalLink, Globe, ListChecks, MessageCircle, MonitorPlay, Play, X } from 'lucide-react'
import { useChat } from '@/agent/ui/chatStore'
import { Button, Modal, cx } from '@/components/ui'
import { useControl } from '@/control/store'
import { open } from '../store'
import type { TaskRow, TaskState } from '../types'
import { hostOf } from '../url'
import { canLive, connect, saveDownload, turnOff, turnOn, useLive, wasPaired } from './client'
import { isOver, loadTasks, tally, useTasks } from './tasks'

export type Layout = 'page' | 'both' | 'results'
/** Sends it to Bobo. The panel shows the work itself, so the chat only opens when the answer was about something else. */
const tell = (text: string) => { const t = Date.now(); void Promise.resolve(useChat.getState().send(text)).then(() => { if ((useTasks.getState().task?.updated ?? 0) < t) useChat.getState().setView('panel') }) }
const STATE: Record<TaskState, string> = { CREATED: 'Starting', UNDERSTANDING: 'Understanding the request', PLANNING: 'Planning', READY: 'Ready', RUNNING: 'Working', WAITING_FOR_USER: 'Waiting for you', PAUSED: 'Not finished', RECOVERING: 'Sorting out a problem', VERIFYING: 'Checking the result', COMPLETED: 'Done', FAILED: 'Did not work', CANCELLED: 'Stopped' }

/** Connects quietly if it was set up before, and shows Bobo's side while it works. */
export function useLiveStart(setLayout: (l: Layout) => void) {
  const running = useControl((s) => (s.session === 'running' || s.session === 'paused') && !!s.plan?.steps.some((x) => x.kind === 'browser.task')), live = useLive((s) => s.state === 'on')
  useEffect(() => { void connect(); void loadTasks() }, [])
  useEffect(() => { if (running && live && matchMedia('(min-width: 900px)').matches) setLayout('both') }, [running, live, setLayout])
}
export function ViewSwitch({ value, onChange }: { value: Layout; onChange: (l: Layout) => void }) {
  const items = [['page', 'Browser', Globe], ['both', 'With Bobo', Columns2], ['results', 'Results', ListChecks]] as const
  return <div className="flex items-center gap-1" role="group" aria-label="View">{items.map(([id, label, I]) => <button key={id} aria-pressed={value === id} onClick={() => onChange(id)} className={cx('flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] transition', value === id ? 'bg-surface-2 font-medium' : 'text-muted hover:bg-surface-2/60')}><I size={15} strokeWidth={1.8} aria-hidden />{label}</button>)}<button onClick={() => useChat.getState().setView('panel')} className="flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] text-muted transition hover:bg-surface-2/60"><MessageCircle size={15} strokeWidth={1.8} aria-hidden />Chat</button></div>
}
export function LiveButton() {
  const { state, name, error } = useLive(), [on, setOn] = useState(false), [code, setCode] = useState(''), [busy, setBusy] = useState(false); if (!canLive()) return null
  const go = async (c?: string) => { setBusy(true); const ok = await turnOn(c); setBusy(false); if (ok) { setOn(false); setCode('') } }, live = state === 'on', digits = code.replace(/\D/g, '')
  return <>
    <button type="button" data-testid="live-button" className={cx('grid size-10 shrink-0 place-items-center rounded-full transition hover:bg-surface-2', live ? 'text-accent' : 'text-ink')} aria-label={live ? 'Live browser is on' : 'Turn on live browser'} title={live ? 'Live browser is on' : 'Turn on live browser'} onClick={() => { setOn(true); if (!live && import.meta.env.DEV) void go() }}><MonitorPlay size={18} /></button>
    <Modal open={on} onClose={() => setOn(false)} title="Live browser">
      {live ? <div className="space-y-4 text-[14px]"><p>Pages open in a real {name || 'browser'} on this computer, with its own sign-ins. Bobo can press, type and choose there, and asks you before anything that buys, books, sends or deletes.</p><div className="flex flex-wrap gap-2"><Button onClick={() => { turnOff(); setOn(false) }}>Turn off</Button></div></div>
        : <div className="space-y-4 text-[14px]"><p>A real browser on this computer, shown inside Hobbay. Any website opens, and Bobo can use it for you while you watch.</p>
          <ol className="list-decimal space-y-2 pl-5"><li>In Hobbay’s folder on this computer, run <code className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[13px]">npm run browser</code>. It needs Node.js and Chrome or Edge.</li><li>Type the six-digit code it shows.</li></ol>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void go(digits) }}><input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="off" aria-label="Six-digit code" placeholder="000 000" className="h-11 w-36 rounded-full border border-line bg-surface px-4 text-center text-[16px] tabular-nums tracking-widest outline-none focus:border-accent" /><Button type="submit" variant="gold" disabled={busy || digits.length !== 6}>{busy ? 'Connecting' : 'Connect'}</Button>{wasPaired() && <Button type="button" disabled={busy} onClick={() => void go()}>Try again without a code</Button>}</form>
          {error && <p role="alert" className="text-[13.5px] text-red-600">{error}</p>}<p className="text-[13px] text-muted">It answers only this computer. Without it, Hobbay’s ordinary browser keeps working as before.</p></div>}
    </Modal>
  </>
}
export function LiveLost() { const lost = useLive((s) => s.state === 'lost'); return lost ? <div role="status" data-testid="live-lost" className="flex flex-wrap items-center justify-between gap-2 bg-surface-2 px-4 py-2 text-[13px]"><span className="min-w-0 flex-1 basis-52">The live browser is not answering. Hobbay keeps trying. If you closed it, start it again.</span><span className="flex gap-2"><Button size="sm" onClick={() => void connect()}>Try now</Button><Button size="sm" onClick={() => turnOff(false)}>Use the ordinary browser</Button></span></div> : null }
export function Downloads() {
  const list = useLive((s) => s.downloads), busy = useControl((s) => s.session === 'running'), [said, setSaid] = useState(''); if (busy || !list.length && !said) return null
  return <div role="status" className="space-y-1.5 bg-surface-2 px-4 py-2 text-[13px]">{list.map((d) => <div key={d.id} className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 flex-1 basis-52 truncate">“{d.name}” from {hostOf(`https://${d.from}`) || d.from}</span><span className="flex gap-2"><Button size="sm" onClick={() => void saveDownload(d.id, true).then((to) => setSaid(to ? `Saved to ${to}` : 'That could not be saved.')).catch((e: Error) => setSaid(e.message))}>Save</Button><Button size="sm" variant="ghost" onClick={() => void saveDownload(d.id, false).catch(() => undefined)}>Discard</Button></span></div>)}{said && <div className="flex items-center justify-between gap-2"><span className="min-w-0 truncate">{said}</span><Button size="sm" variant="ghost" onClick={() => setSaid('')}>Dismiss</Button></div>}</div>
}

const card = 'glass flex min-h-0 flex-col overflow-hidden rounded-[22px] border border-line'
const Head = ({ t }: { t: TaskRow }) => <div className="flex items-start justify-between gap-3"><p className="min-w-0 text-[14.5px] font-medium [overflow-wrap:anywhere]">{t.goal}</p><span data-testid="task-state" className={cx('flex shrink-0 items-center gap-1.5 text-[12.5px]', t.state === 'COMPLETED' ? 'text-emerald-700' : t.state === 'FAILED' ? 'text-red-600' : 'text-muted')}>{t.state === 'COMPLETED' ? <Check size={14} aria-hidden /> : t.state === 'FAILED' ? <AlertTriangle size={14} aria-hidden /> : ['WAITING_FOR_USER', 'PAUSED', 'CANCELLED'].includes(t.state) ? null : <Loader size={14} />}{STATE[t.state]}</span></div>
const Title = ({ children }: { children: string }) => <h3 className="mb-1.5 text-[12.5px] font-medium text-muted">{children}</h3>
export function AgentPanel({ onResults }: { onResults: () => void }) {
  const { task: t } = useTasks(), [text, setText] = useState(''), confirm = useControl((s) => s.confirm), running = useControl((s) => s.session === 'running' || s.session === 'paused')
  return (
    <aside data-testid="agent-panel" aria-label="Bobo’s work" className={cx(card, 'w-[330px] shrink-0 max-md:max-h-[42%] max-md:w-full')}>
      <div className="min-h-0 flex-1 space-y-5 overflow-auto p-4 text-[13.5px]">
        {!t ? <p className="text-muted">Tell Bobo what you want done on the web, in your own words. Its plan and each step appear here.</p> : <><Head t={t} />
          {t.now && running && <p className="rounded-2xl bg-surface-2 px-3 py-2.5" aria-live="polite">{t.now}</p>}{confirm && <p className="rounded-2xl border border-accent/40 bg-accent/10 px-3 py-2.5">Bobo needs your yes or no.</p>}
          {t.question && !running && <p className="rounded-2xl border border-accent/40 bg-accent/10 px-3 py-2.5">{t.question}</p>}{t.error && !isOver(t) && <p role="alert" className="rounded-2xl bg-surface-2 px-3 py-2.5">{t.error}</p>}
          {t.answer && !running && !t.question && <p data-testid="task-answer" className="whitespace-pre-line rounded-2xl bg-surface-2 px-3 py-2.5 [overflow-wrap:anywhere]">{t.answer}</p>}
          {t.plan.length > 0 && !isOver(t) && <section><Title>Planned next (may change)</Title><ul className="space-y-1.5">{t.plan.map((x, i) => <li key={i} className="flex gap-2"><Circle size={13} className="mt-1 shrink-0 text-muted/60" aria-hidden />{x}</li>)}</ul></section>}
          {t.steps.length > 0 && <section><Title>{`Steps (${t.steps.filter((x) => x.ok).length} done${t.steps.some((x) => !x.ok) ? `, ${t.steps.filter((x) => !x.ok).length} did not work` : ''})`}</Title><ol className="space-y-1.5">{t.steps.map((x, i) => <li key={i} className="flex gap-2">{x.ok ? <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" aria-label="Done" /> : <X size={14} className="mt-0.5 shrink-0 text-red-500" aria-label="Did not work" />}<span className="min-w-0 [overflow-wrap:anywhere]">{x.label}{x.note && <span className="block text-[12.5px] text-muted">{x.note}</span>}</span></li>)}</ol></section>}
          {t.approvals.length > 0 && <section><Title>You were asked</Title><ul className="space-y-1">{t.approvals.map((x, i) => <li key={i}>{x.what.replace(/^\w+: /, '')} on {x.host}: {x.ok ? 'yes' : 'no'}</li>)}</ul></section>}
          {!running && <div className="flex flex-wrap gap-2">{!isOver(t) && <><Button size="sm" variant="gold" icon={<Play size={14} />} onClick={() => tell('continue')}>Continue</Button><Button size="sm" onClick={() => tell('cancel browser task')}>Drop it</Button></>}{(t.items.length > 0 || t.answer) && <Button size="sm" onClick={onResults}>See results</Button>}</div>}</>}
      </div>
      {!running && <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { tell(text.trim()); setText('') } }}><input value={text} onChange={(e) => setText(e.target.value)} aria-label="Tell Bobo what to do" placeholder="What should Bobo do?" className="h-10 min-w-0 flex-1 rounded-full border border-line bg-surface px-4 text-[14px] outline-none focus:border-accent" /><Button type="submit" size="sm" disabled={!text.trim()}>Go</Button></form>}
    </aside>
  )
}
export function ResultsPanel({ onOpen }: { onOpen: () => void }) {
  const { task: now, past } = useTasks(), [id, setId] = useState<string | null>(null), t = past.find((x) => x.id === id) ?? now, show = (u: string) => { open(u); onOpen() }
  const keys = [...new Set((t?.items ?? []).flatMap((x) => Object.keys(x.facts)))].slice(0, 7)
  return (
    <section data-testid="results-panel" aria-label="Results" className={cx(card, 'min-w-0 flex-1')}><div className="min-h-0 flex-1 space-y-6 overflow-auto p-5 text-[14px]">
      {!t ? <p className="text-muted">What Bobo finds appears here.</p> : <><Head t={t} />{t.answer && <p className="max-w-[70ch] whitespace-pre-line leading-relaxed [overflow-wrap:anywhere]">{t.answer}</p>}{tally(t) && <p className="text-[13px] text-muted">{tally(t)}{t.evidence && t.state === 'COMPLETED' ? ` The page says: “${t.evidence}”` : ''}</p>}
        {t.items.length > 0 && <div className="overflow-x-auto"><table className="w-full min-w-[420px] border-collapse text-left text-[13.5px]"><thead><tr className="text-muted"><th className="py-2 pr-4 font-medium">Found</th>{keys.map((k) => <th key={k} className="py-2 pr-4 font-medium first-letter:uppercase">{k}</th>)}</tr></thead><tbody>{t.items.map((x, i) => <tr key={i} className="border-t border-line align-top"><td className="py-2.5 pr-4"><button className="text-left font-medium underline decoration-line underline-offset-4 hover:decoration-accent" onClick={() => show(x.url)}>{x.title}</button><span className="block text-[12.5px] text-muted">{hostOf(x.url)}</span></td>{keys.map((k) => <td key={k} className="py-2.5 pr-4 tabular-nums">{x.facts[k] ?? <span className="text-muted">not shown</span>}</td>)}</tr>)}</tbody></table></div>}
        {t.notes.length > 0 && <div><Title>Notes</Title><ul className="space-y-1.5">{t.notes.map((x, i) => <li key={i}>{x.text} <span className="text-[12.5px] text-muted">{hostOf(x.url)}</span></li>)}</ul></div>}
        {t.pages.length > 0 && <div><Title>Pages</Title><ul className="space-y-1">{t.pages.map((x) => <li key={x.url}><button className="flex max-w-full items-center gap-2 text-left hover:underline" onClick={() => show(x.url)}><ExternalLink size={13} className="shrink-0 text-muted" aria-hidden /><span className="truncate">{x.title || x.url}</span><span className="shrink-0 text-[12.5px] text-muted">{hostOf(x.url)}, {x.read ? 'read' : 'opened only'}</span></button></li>)}</ul></div>}</>}
      {past.length > 1 && <div><Title>Earlier tasks</Title><ul className="space-y-1">{past.filter((x) => x.id !== t?.id).slice(0, 12).map((x) => <li key={x.id}><button className="flex w-full items-baseline justify-between gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-surface-2" onClick={() => setId(x.id)}><span className="min-w-0 truncate">{x.goal}</span><span className="shrink-0 text-[12.5px] text-muted">{STATE[x.state]}</span></button></li>)}</ul></div>}
    </div></section>
  )
}
