import { lazy, memo, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight, Clock3, Paperclip, Pencil, RotateCcw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { cx } from '@/components/ui'
import type { ChatCard } from '@/db/types'
import { ImageJobCard } from '@/imageStudio/ui/ImageJobCard'
import { looksRich, plainText } from '@/lib/markdown'
import { downloadAttachment } from '@/plugins/zoho'
import { AuditCard } from '../AuditCard'
import { canRedo, useChat, type UiMessage } from '../chatStore'
import { useStream } from '../../stream'
import { spent, Steps } from '../ActivityIndicator'
import { MadeCard, SentFile } from './FileCard'
import { CopyButton, Markdown } from './Markdown'

const ICON: Record<string, string> = { note: '📝', task: '✅', tasks: '✅', reminder: '⏰', reminders: '⏰', alarm: '⏰', event: '📅', focus: '🎯', game: '🎮', progress: '📊', navigation: '↗', search: '🔎', music: '🎵', workflow: '⚙️', knowledge: '💡', web: '🌐' }

/** A looked-up article: its picture, what it is, and where it came from. The whole card opens the source. */
function WebCard({ c }: { c: ChatCard }) {
  const [broken, setBroken] = useState(false)
  const lines = c.lines ?? []
  return (
    <a href={c.link} target="_blank" rel="noopener noreferrer" data-testid="web-card" className="w-full max-w-[88%] overflow-hidden rounded-2xl border border-line bg-surface-1 transition active:scale-[.99]">
      {c.image && !broken && <img src={c.image} alt={c.title} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="block h-auto max-h-64 w-full border-b border-line object-cover object-top" />}
      <span className="block p-3">
        <span className="block text-[13.5px] font-semibold">{c.title}</span>
        {lines.map((l, i) => <span key={i} className={cx('mt-0.5 block text-[12px]', i === lines.length - 1 ? 'text-muted' : 'text-ink/80')}>{l}</span>)}
        <span className="mt-2 inline-flex items-center gap-0.5 text-[12.5px] font-medium text-accent">Open article<ChevronRight size={13} /></span>
      </span>
    </a>
  )
}

const Tool = ({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: React.ReactNode }) => <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={onClick} className={cx('grid h-8 w-8 place-items-center rounded-full hover:bg-surface-2 hover:text-ink', on ? 'text-accent' : 'text-muted')}>{children}</button>

/** Where in the files an answer came from. Closed until asked for, so the answer stays easy to read. */
function Sources({ m }: { m: UiMessage }) {
  const [open, setOpen] = useState(false); if (!m.sources?.length) return null; const n = m.sources.length
  return (
    <div className="w-full max-w-[640px]" data-testid="sources">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 rounded-full px-1 py-1 text-[12px] text-muted hover:text-ink"><ChevronRight size={13} className={cx('transition-transform', open && 'rotate-90')} />{n} source{n === 1 ? '' : 's'}</button>
      {open && <ol className="mt-1 space-y-1.5 rounded-2xl border border-line bg-surface p-3 text-[12.5px]">{m.sources.map((s, i) => <li key={i}><span className="font-medium">{s.name}</span> <span className="text-muted">({s.ref})</span><span className="block text-ink/75">{s.quote}</span></li>)}</ol>}
    </div>
  )
}

/** What was really done for this reply. Closed until asked for. */
function Did({ m }: { m: UiMessage }) {
  const [open, setOpen] = useState(false); const l = m.did!; const bad = l.filter((x) => !x.ok).length
  return (
    <div className="w-full max-w-[640px]" data-testid="did">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 rounded-full px-1 py-1 text-[12px] text-muted hover:text-ink"><ChevronRight size={13} className={cx('transition-transform', open && 'rotate-90')} />{spent(m.took) ? `Worked for ${spent(m.took)}` : 'What I did'} ({l.length} step{l.length === 1 ? '' : 's'}{bad ? `, ${bad} failed` : ''})</button>
      {open && <div className="mt-1 rounded-2xl border border-line bg-surface p-3"><Steps list={l.map((x) => ({ text: x.text, state: x.ok ? 'done' : 'failed', error: x.error, ms: x.ms }))} /></div>}
    </div>
  )
}

const VisualCard = lazy(() => import('@/visual/ui/VisualCard'))
export const Message = memo(function Message({ m, last, wide, unanswered, onAnswer }: { m: UiMessage; last: boolean; wide?: boolean; /** Sent, but the app was closed before it was answered. */ unanswered?: boolean; onAnswer: (t: string) => void }) {
  const mine = m.role === 'user'; const chat = useChat.getState(); const box = useRef<HTMLDivElement>(null)
  // the card under a looked-up answer already links to the article, so the raw address is left out of the bubble
  const body = !mine && m.cards?.some((c) => c.kind === 'web') ? m.text.replace(/\n\nSource: .+ — https?:\/\/\S+$/, '') : m.text
  const rich = !mine && looksRich(body); const real = m.id !== 'welcome'
  useEffect(() => { if (last && !mine && Date.now() - m.at < 3000) box.current?.scrollIntoView?.({ block: 'nearest' }) }, [last, mine, m.at])
  return (
    <div ref={box} data-testid={mine ? 'user-message' : 'bobo-message'} data-message={m.id} className={cx('chat-row group flex flex-col gap-1.5', mine ? 'items-end' : 'items-start')}>
      {mine && m.files?.length ? <div className="flex max-w-full flex-wrap justify-end gap-1.5">{m.files.map((id) => <SentFile key={id} id={id} />)}</div> : null}
      {!mine && (m.did?.length ?? 0) > 1 && <Did m={m} />}
      {body && <div className={cx('break-words text-[14.5px]', mine ? 'max-w-[88%] whitespace-pre-wrap rounded-[20px] rounded-br-md bg-ink px-3.5 py-2.5 leading-snug text-bg' : cx(wide ? 'w-full max-w-[760px] py-0.5 text-[15px] leading-relaxed' : 'max-w-[94%] rounded-[20px] rounded-bl-md bg-surface-2 px-3.5 py-2.5 leading-snug', 'text-ink', !rich && 'whitespace-pre-wrap', m.failed && 'rounded-2xl px-3.5 py-2.5 ring-1 ring-[#c4808f]/50'))}>{rich ? <Markdown text={body} /> : body}</div>}
      {m.partial && real && <div className="px-1 text-[11px] text-muted">Stopped{m.engine ? ' before it was finished' : ''}</div>}
      {!mine && m.source && m.source !== 'local' && !(m.source === 'app' && (m.pendingConfirm || m.failed)) && <div className="px-1 text-[10.5px] text-muted">{m.engine === 'provider' ? 'Written by AI' : m.engine === 'device' ? 'From your files, on this device' : m.source === 'online' ? 'From the web (you allowed this)' : m.source === 'knowledge' ? 'Offline knowledge' : 'Done in the app'}</div>}
      {!mine && m.files?.map((id) => <MadeCard key={id} id={id} />)}
      {!mine && <Sources m={m} />}
      {m.recalled?.length ? <div className="flex flex-wrap gap-1.5" data-testid="recalled">{[...new Map(m.recalled.map((r) => [r.conversationId, r])).values()].map((r) => <button key={r.conversationId} type="button" title={r.why} onClick={() => void chat.openConversation(r.conversationId)} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-1 px-2.5 py-1 text-[12px] text-muted hover:text-ink">Earlier chat: {r.title}<ChevronRight size={12} /></button>)}</div> : null}
      {m.cards?.map((c, i) => (c.visual ? <Suspense key={i} fallback={<div className="h-40 w-full max-w-[640px] animate-pulse rounded-2xl bg-surface-2 motion-reduce:animate-none" />}><VisualCard v={c.visual} live={last} /></Suspense> : c.auditId ? <AuditCard key={i} id={c.auditId} /> : c.kind === 'imagejob' && c.link?.startsWith('job:') ? <ImageJobCard key={i} jobId={c.link.slice(4)} /> : c.kind === 'web' && c.link && /^https:/.test(c.link) ? <WebCard key={i} c={c} /> :
        <div key={i} className={cx('w-full max-w-[88%] rounded-2xl border p-3', c.tone === 'warn' ? 'border-[#c4808f]/40 bg-[#c4808f]/8' : 'border-line bg-surface-1')}>
          <div className="flex items-center gap-2 text-[13px] font-semibold"><span aria-hidden>{ICON[c.kind] ?? '•'}</span><span className="truncate">{c.title}</span>{c.tone === 'ok' && <Check size={13} className="ml-auto text-[#4f8a6a]" />}</div>
          {c.lines?.length ? <ul className="mt-1.5 space-y-0.5 text-[12.5px] text-muted">{c.lines.slice(0, 6).map((l, j) => <li key={j} className="truncate">{l}</li>)}</ul> : null}
          {c.attachments?.length ? <div className="mt-2 flex flex-col gap-1.5">{c.attachments.map((a) => <AttachmentButton key={a.ref} a={a} />)}</div> : null}
          {c.link && (/^https?:/.test(c.link) ? <a href={c.link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-0.5 text-[12.5px] font-medium text-accent">Open<ChevronRight size={13} /></a> : <Link to={c.link} onClick={() => useChat.getState().setView('closed')} className="mt-2 inline-flex items-center gap-0.5 text-[12.5px] font-medium text-accent">Open<ChevronRight size={13} /></Link>)}
        </div>
      ))}
      {last && !mine && m.pendingConfirm && (
        <div role="status" className="flex items-center gap-1.5 px-1 text-[11.5px] text-muted"><Clock3 size={12} aria-hidden />Waiting for confirmation…</div>
      )}
      {last && !mine && m.pendingConfirm && (
        <div className="flex gap-2" role="group" aria-label="Confirm action"><button onClick={() => onAnswer('yes')} className="rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-bg">Yes, do it</button><button onClick={() => onAnswer('no')} className="rounded-full bg-surface-2 px-4 py-2 text-[13px] font-medium">Cancel</button></div>
      )}
      {last && !mine && m.chips?.includes('Yes, allow') && <div role="status" className="flex items-center gap-1.5 px-1 text-[11.5px] text-muted"><Clock3 size={12} aria-hidden />Waiting for permission…</div>}
      {last && !mine && !m.pendingConfirm && m.chips?.length ? <div className="flex flex-wrap gap-1.5">{m.chips.map((c) => <button key={c} onClick={() => onAnswer(c)} className="rounded-full border border-line bg-surface-1 px-3 py-1.5 text-[12.5px] hover:bg-surface-2">{c}</button>)}</div> : null}
      {(real || !mine) && !m.pendingConfirm && real && (
        <div className={cx('chat-tools flex items-center', mine ? '-mr-1' : '-ml-1')}>
          <CopyButton text={() => (mine ? m.text : rich ? plainText(m.text) : m.text)} label="Copy message" />
          {mine && <Tool label="Edit message" onClick={() => chat.setDraft({ text: m.text, edit: m.id })}><Pencil size={14} /></Tool>}
          {!mine && last && canRedo(m) && <Tool label={m.failed ? 'Try again' : 'Answer again'} onClick={() => void chat.again()}><RotateCcw size={14} /></Tool>}
          {!mine && !m.failed && <><Tool label="Good answer" on={m.feedback === 'up'} onClick={() => void chat.rate(m.id, m.feedback === 'up' ? undefined : 'up')}><ThumbsUp size={14} /></Tool><Tool label="Bad answer" on={m.feedback === 'down'} onClick={() => void chat.rate(m.id, m.feedback === 'down' ? undefined : 'down')}><ThumbsDown size={14} /></Tool></>}
        </div>
      )}
      {unanswered && <div role="status" className="flex items-center gap-2 text-[12.5px] text-muted">This wasn’t answered: Hobbay was closed or reloaded.<button type="button" onClick={() => void chat.again()} className="rounded-full bg-surface-2 px-3 py-1.5 font-medium text-ink">Try again</button></div>}
    </div>
  )
})
/** Words from the AI provider as they really arrive. Empty when nothing is being sent. */
export function Streaming({ wide }: { wide?: boolean }) { const text = useStream((s) => s.text); return text ? <div data-testid="streaming" className={cx('text-ink', wide ? 'w-full max-w-[760px] text-[15px] leading-relaxed' : 'max-w-[94%] rounded-[20px] rounded-bl-md bg-surface-2 px-3.5 py-2.5 text-[14.5px] leading-snug')}><Markdown text={text} /></div> : null }

function AttachmentButton({ a }: { a: { name: string; size?: number; ref: string } }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | string>('idle')
  const kb = a.size ? (a.size > 1048576 ? `${(a.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(a.size / 1024))} KB`) : ''
  return (
    <div>
      <button disabled={state === 'busy'} onClick={async () => { setState('busy'); const r = await downloadAttachment(a.ref); setState(r.ok ? 'done' : r.error) }}
        className="flex w-full items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-left text-[12.5px] font-medium transition active:scale-[.98] disabled:opacity-60"><Paperclip size={14} className="shrink-0 text-accent" /><span className="min-w-0 flex-1 truncate">{a.name}</span><span className="shrink-0 text-muted">{state === 'busy' ? 'Downloading…' : state === 'done' ? 'Saved ✓' : kb}</span></button>
      {state !== 'idle' && state !== 'busy' && state !== 'done' && <p role="alert" className="mt-1 text-[11.5px] text-[#c4808f]">{state}</p>}
    </div>
  )
}
