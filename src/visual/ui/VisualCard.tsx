/** A visual inside Bobo's answer: a guide to walk through, a diagram, two things side by side, or pictures. Under each picture it says what it is and where it is from. */
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, ChevronRight, ImageOff, List, Maximize2, Minus, Plus } from 'lucide-react'
import { useChat } from '@/agent/ui/chatStore'
import { Modal, cx } from '@/components/ui'
import { showStep } from '../flow'
import { cap, ORIGIN, type Control, type Picture, type Screen, type Step, type Visual } from '../types'
import { DiagramView } from './DiagramView'

type Guide = Extract<Visual, { kind: 'guide' }>
const ask = (t: string) => { void useChat.getState().send(t) }
const pill = 'inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition disabled:opacity-35'
const when = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

function Shown({ p, big, zoom = 1 }: { p: Picture; big?: boolean; zoom?: number }) {
  const [bad, setBad] = useState(false), s = p.source; if (bad) return <figure className="rounded-xl border border-line bg-surface p-4 text-[13px] text-muted"><span className="flex items-center gap-2"><ImageOff size={16} aria-hidden />This picture can’t be loaded now.</span><span className="mt-1 block">{p.alt}</span></figure>
  return (
    <figure className="min-w-0"><div className="overflow-auto rounded-xl border border-line bg-white"><div className="relative mx-auto" style={{ width: big ? `${100 * zoom}%` : undefined }}>
      <img src={p.url} alt={p.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" width={p.w} height={p.h} onError={() => setBad(true)} className={cx('mx-auto block h-auto w-full', !big && !p.mark && 'max-h-[300px] w-auto max-w-full object-contain')} />
      {p.mark && <span data-testid="visual-mark" role="img" aria-label={`Marked: ${p.mark.label}`} className="absolute rounded-md border-[3px] border-[#c8452f] shadow-[0_0_0_3px_#fff]" style={{ left: `calc(${p.mark.x}% - 5px)`, top: `calc(${p.mark.y}% - 5px)`, width: `calc(${p.mark.w}% + 10px)`, height: `calc(${p.mark.h}% + 10px)` }} />}
    </div></div>
      <figcaption className="mt-1.5 text-[12px] leading-snug text-muted">{ORIGIN[p.origin]}{s && <>: <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline decoration-line underline-offset-2 hover:decoration-accent">{s.publisher}</a>{s.author ? `, by ${s.author}` : ''}{s.license ? `. Licence: ${s.license}` : ''}. {when(s.at)}</>}</figcaption></figure>)
}

const CTRL: Record<Control['kind'], string> = { menu: 'justify-between', button: 'justify-center', field: 'justify-between', toggle: 'justify-between', item: 'justify-between', text: 'justify-between' }
/** A drawing of the control to use, from its name. Not the program's real look, and it says so. */
function ScreenView({ s, n }: { s: Screen; n: number }) {
  return (
    <figure data-testid="visual-screen"><div className="overflow-hidden rounded-xl border border-line bg-[#fffdf8]">
      <div className="flex min-h-9 flex-wrap items-center gap-x-1 gap-y-0.5 border-b border-line bg-surface-2/70 px-3.5 py-1.5 text-[12.5px]"><span className="font-medium">{s.app}</span>{s.path.map((p, i) => <span key={i} className="flex items-center gap-1 text-muted"><ChevronRight size={12} aria-hidden /><span className="text-ink">{p}</span></span>)}</div>
      <div className="flex flex-col gap-3 p-4">{s.controls.map((c, i) => { const on = i === s.target; return (
        <div key={i} className="relative w-full max-w-[340px]" data-target={on || undefined}>
          <div className={cx('flex min-h-10 items-center gap-3 px-3.5 text-[13.5px]', CTRL[c.kind], c.kind === 'button' ? 'w-fit rounded-lg border border-line bg-surface-2 px-5 font-medium' : c.kind === 'text' ? '' : 'rounded-lg border border-line bg-white', on && 'outline outline-[2.5px] outline-offset-[3px] outline-[#c8452f]')}>
            <span className={cx(c.kind === 'field' && 'text-muted')}>{c.label}</span>{c.kind === 'menu' && <ChevronRight size={15} className="text-muted" aria-hidden />}{c.kind === 'field' && <span className="h-5 min-w-16 border-b border-muted/40 text-ink">{c.value}</span>}{c.kind === 'toggle' && <span aria-hidden className={cx('flex h-5 w-9 items-center rounded-full p-0.5', on ? 'justify-end bg-accent' : 'bg-surface-3')}><span className="size-4 rounded-full bg-white" /></span>}{(c.kind === 'item' || c.kind === 'text') && c.value && <span className="text-muted">{c.value}</span>}
          </div>{on && <span aria-label="Use this one" role="img" className="absolute -left-2.5 -top-2.5 grid size-5 place-items-center rounded-full bg-[#c8452f] text-[11px] font-semibold text-white">{n}</span>}
        </div>) })}</div>
    </div><figcaption className="mt-1.5 text-[12px] text-muted">{ORIGIN.schematic}. Your screen may look different.</figcaption></figure>)
}
const One = ({ s, n, big, zoom }: { s: Step; n: number; big?: boolean; zoom?: number }) => <div className={cx('grid gap-3', (s.picture || s.screen) && 'visual-step')}>
  <div className="min-w-0"><h4 className="text-[15px] font-semibold leading-snug">{n}. {s.title}</h4>{s.text !== s.title && s.text.replace(/\.$/, '') !== s.title && <p className="mt-1 text-[14.5px] leading-relaxed">{s.text}</p>}{s.expect && <p className="mt-2 text-[13.5px] text-muted">After it: {s.expect}</p>}{s.warn && <p className="mt-2 rounded-xl bg-[color-mix(in_srgb,var(--warn)_14%,transparent)] px-3 py-2 text-[13.5px]">Take care: {s.warn}</p>}</div>
  {s.picture ? <Shown p={s.picture} big={big} zoom={zoom} /> : s.screen ? <ScreenView s={s.screen} n={n} /> : null}</div>

function GuideView({ v, big, zoom, live }: { v: Guide; big?: boolean; zoom?: number; live?: boolean }) {
  const [at, setAt] = useState(Math.min(v.at, v.steps.length - 1)), [all, setAll] = useState(false), n = v.steps.length, go = (k: number) => { setAt(k); if (live) showStep(v, k) }
  useEffect(() => setAt(Math.min(v.at, n - 1)), [v.at, n])
  return (
    <div>
      {all ? <ol className="space-y-5">{v.steps.map((s, i) => <li key={i}><One s={s} n={i + 1} big={big} zoom={zoom} /></li>)}</ol> : <div aria-live="polite"><One s={v.steps[at]} n={at + 1} big={big} zoom={zoom} /></div>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {!all && <><button type="button" className={cx(pill, 'bg-surface-2 hover:bg-surface-3')} disabled={!at} onClick={() => go(at - 1)}><ArrowLeft size={15} aria-hidden />Back</button><button type="button" className={cx(pill, 'bg-ink text-bg')} disabled={at >= n - 1} onClick={() => go(at + 1)}>Next<ArrowRight size={15} aria-hidden /></button><span className="px-1 text-[13px] tabular-nums text-muted" data-testid="visual-at">Step {at + 1} of {n}</span></>}
        <button type="button" className={cx(pill, 'ml-auto text-muted hover:bg-surface-2')} aria-pressed={all} onClick={() => setAll(!all)}><List size={15} aria-hidden />{all ? 'One at a time' : 'All steps'}</button>
      </div>
      {live && !big && !all && <button type="button" onClick={() => ask(`Explain step ${at + 1}`)} className="mt-1 px-1 py-1.5 text-[13px] font-medium text-accent hover:underline">Ask about this step</button>}
    </div>)
}
function Body({ v, big, zoom, live }: { v: Visual; big?: boolean; zoom?: number; live?: boolean }): ReactNode {
  if (v.kind === 'guide') return <GuideView v={v} big={big} zoom={zoom} live={live} />
  if (v.kind === 'diagram') return <DiagramView d={v.diagram} title={v.title} zoom={zoom} />
  if (v.kind === 'images') return <div className={cx('grid gap-4', v.pictures.length > 1 && !big && 'grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))]')}>{v.pictures.map((p) => <Shown key={p.url} p={p} big={big} zoom={zoom} />)}</div>
  return <div className="space-y-5"><div className="grid grid-cols-2 gap-4">{v.sides.map((s) => <div key={s.name} className="min-w-0 space-y-2"><h4 className="text-[15px] font-semibold [overflow-wrap:anywhere]">{s.name}</h4>{s.picture && <Shown p={s.picture} />}{s.about && <p className="text-[13.5px] leading-relaxed">{s.about}</p>}</div>)}</div>
    {v.rows.length > 0 && <div className="overflow-x-auto"><table className="w-full border-collapse text-left text-[13.5px]"><thead><tr className="text-muted"><th className="py-2 pr-3 font-medium"><span className="sr-only">What</span></th>{v.sides.map((s) => <th key={s.name} className="py-2 pr-3 font-medium">{s.name}</th>)}</tr></thead><tbody>{v.rows.map((r) => <tr key={r.what} className="border-t border-line align-top"><th scope="row" className="py-2 pr-3 font-medium">{r.what}</th>{r.values.map((x, i) => <td key={i} className="py-2 pr-3">{x}</td>)}</tr>)}</tbody></table></div>}</div>
}
export default function VisualCard({ v, live }: { v: Visual; /** The last answer: its step is the one follow-ups are about. */ live?: boolean }) {
  const [big, setBig] = useState(false), [zoom, setZoom] = useState(1), from = [...new Map(v.sources.map((s) => [s.url, s])).values()]
  return (
    <section data-testid="visual" data-kind={v.kind} aria-label={v.title} className="@container w-full max-w-[720px] rounded-2xl border border-line bg-surface p-4">
      <header className="mb-3 flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-[16px] font-semibold leading-snug [overflow-wrap:anywhere]">{cap(v.title)}</h3>{v.kind === 'guide' && v.platform && <p className="text-[12.5px] text-muted">For {v.platform}</p>}</div><button type="button" aria-label="Open full screen" title="Open full screen" onClick={() => { setZoom(1); setBig(true) }} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><Maximize2 size={16} /></button></header>
      <Body v={v} live={live} />
      {(v.kind === 'guide' || v.kind === 'compare' || v.kind === 'diagram') && <p className="mt-3 border-t border-line pt-2.5 text-[12px] leading-snug text-muted">{v.kind === 'guide' && from[0] ? <>{v.basis === 'official' ? 'Steps from' : 'Based on'} <a href={from[0].url} target="_blank" rel="noopener noreferrer" className="underline decoration-line underline-offset-2">{from[0].publisher}</a>, {when(from[0].at)}. Newer versions may differ.</> : v.basis === 'ai' ? `Written by AI${v.kind === 'compare' ? '. The pictures are only illustrations' : ''}. Check anything important.` : v.kind === 'diagram' ? 'Calculated on this device.' : 'Words from Wikipedia. The pictures are only illustrations.'}</p>}
      {big && createPortal(<div className="relative z-[9200]"><Modal open wide onClose={() => setBig(false)} title={v.title}><div className="mb-3 flex items-center gap-1" role="group" aria-label="Zoom"><button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom - .5))} className="grid size-9 place-items-center rounded-full bg-surface-2 disabled:opacity-40"><Minus size={15} /></button><span className="w-14 text-center text-[13px] tabular-nums">{Math.round(zoom * 100)}%</span><button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(Math.min(3, zoom + .5))} className="grid size-9 place-items-center rounded-full bg-surface-2 disabled:opacity-40"><Plus size={15} /></button></div><Body v={v} big zoom={zoom} /></Modal></div>, document.body)}
    </section>)
}
