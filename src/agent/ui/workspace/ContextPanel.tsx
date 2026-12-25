import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Eye, EyeOff, X } from 'lucide-react'
import { cx } from '@/components/ui'
import { plainText } from '@/lib/markdown'
import { shorten } from '@/files/facts'
import { useFiles } from '@/files/store'
import { stateNow } from '@/files/work'
import { useApp } from '@/store/app'
import { buildContext, roughTokens, trimLine, windowOf, type Context } from '../../chatContext'
import { getConversation } from '../../storage'
import { useChat } from '../chatStore'
import { KindIcon } from './FileCard'

const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="border-t border-line px-4 py-3.5 first:border-0"><h3 className="mb-2 text-[13px] font-semibold">{title}</h3>{children}</section>
const Line = ({ k, v }: { k: string; v: ReactNode }) => <div className="flex justify-between gap-4 py-0.5 text-[12.5px]"><dt className="shrink-0 text-muted">{k}</dt><dd className="min-w-0 break-words text-right">{v}</dd></div>
function Use({ out, name, onChange, disabled }: { out: boolean; name: string; onChange: () => void; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={!out} disabled={disabled} aria-label={`Use ${name} in this chat`} title={out ? 'Left out. Tap to use it again.' : 'In use. Tap to leave it out of the next request.'} onClick={onChange} className={cx('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] disabled:opacity-40', out ? 'bg-surface-2 text-muted' : 'bg-accent/10 text-accent')}>{out ? <EyeOff size={13} /> : <Eye size={13} />}{out ? 'Left out' : 'In use'}</button>
}

/** What Bobo works from in this chat, and the choice to leave any of it out. Built by the same code that prepares the next request. */
export function ContextPanel({ onClose }: { onClose: () => void }) {
  const id = useChat((s) => s.conversationId); const messages = useChat((s) => s.messages); const typing = useChat((s) => s.typing); const files = useFiles((s) => s.files); const settings = useApp((s) => s.settings); const update = useChat((s) => s.toggleOut)
  const [c, setC] = useState<Context | null>(null); const [topic, setTopic] = useState(''); const [n, setN] = useState(0); const [past, setPast] = useState<Record<string, string>>({}); const [error, setError] = useState('')
  useEffect(() => { let on = true; void Promise.all([buildContext(id), stateNow()]).then(([x, d]) => { if (!on) return; setError(''); setC(x); const f = x.files.find((y) => y.id === d.files?.[d.files.length - 1]); setTopic(d.focus && f && !f.out ? shorten(d.focus.text, 110) : f && !f.out ? f.name : '') }).catch((e) => { if (on) setError(`This couldn’t be read: ${e instanceof Error ? e.message : String(e)}`) }); return () => { on = false } }, [id, messages, files, settings, n])
  const flip = async (key: string) => { await update(key); setN((x) => x + 1) }
  const out = new Set(c?.conversation?.excluded); const saved = !!c?.conversation; const recalled = [...new Map(messages.flatMap((m) => m.recalled ?? []).map((r) => [r.conversationId, r])).values()]
  const ids = recalled.map((r) => r.conversationId).join()
  useEffect(() => { let on = true; void Promise.all(ids.split(',').filter(Boolean).map(async (x) => [x, (await getConversation(x))?.title ?? '(deleted)'] as const)).then((l) => { if (on) setPast(Object.fromEntries(l)) }); return () => { on = false } }, [ids])
  const jump = (m: string) => { const el = document.querySelector<HTMLElement>(`[data-message="${m}"]`); if (innerWidth < 1100) onClose(); setTimeout(() => { el?.scrollIntoView({ block: 'center' }); el?.classList.add('chat-found'); setTimeout(() => el?.classList.remove('chat-found'), 1600) }, 60) }
  const window_ = c && windowOf(c.model); const u = c?.conversation?.usage; const share = window_ && u?.total ? Math.round((u.total / window_) * 100) : null
  return (
    <div className="flex h-full flex-col" role="region" aria-label="Context window">
      <header className="flex items-center justify-between px-4 pb-2 pt-[max(12px,env(safe-area-inset-top))]"><h2 className="text-[15px] font-semibold">Context window</h2><button type="button" onClick={onClose} aria-label="Close context window" className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><X size={17} /></button></header>
      {error && <p role="alert" className="mx-4 mb-2 text-[12.5px] text-[#b4506a]">{error}</p>}
      {c && <div className="min-h-0 flex-1 overflow-y-auto">
        <Part title="This chat"><dl><Line k="Name" v={c.conversation?.title ?? 'Not saved'} /><Line k="Talking about" v={topic || 'Nothing in particular yet'} /><Line k="Status" v={typing ? 'Working on a reply' : 'Ready'} /><Line k="Id" v={<code className="text-[11px] text-muted">{c.conversation?.id ?? '–'}</code>} /></dl></Part>
        <Part title={`Files (${c.files.length})`}>
          {c.files.length ? <ul className="space-y-1.5">{c.files.map((f) => <li key={f.id} className="flex items-center gap-2.5"><span className="text-accent"><KindIcon kind={f.kind} size={16} /></span><span className="min-w-0 flex-1"><button type="button" disabled={!f.messageId} onClick={() => f.messageId && jump(f.messageId)} className="block max-w-full truncate text-left text-[13px] enabled:hover:underline" title={f.messageId ? 'Show the message it came with' : undefined}>{f.name}</button><span className="block text-[11.5px] text-muted">{f.status === 'ready' ? `${f.origin === 'generated' ? `Made here, version ${f.version}` : f.messageId ? 'Added by you' : 'Not sent yet'} · about ${roughTokens(f.content?.blocks.map((b) => b.text).join(' ') ?? '').toLocaleString()} tokens` : f.status === 'reading' ? 'Being read' : 'Couldn’t be read'}</span></span><Use out={f.out} name={f.name} disabled={!saved} onChange={() => void flip(`file:${f.id}`)} /></li>)}</ul> : <p className="text-[12.5px] text-muted">No files in this chat.</p>}
          {c.files.length > 0 && <p className="mt-2 text-[11.5px] text-muted">Leaving a file out doesn’t delete it.</p>}
        </Part>
        <Part title={`Earlier messages (${c.recent.length})`}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-[12.5px] text-muted"><span>{c.provider ? 'Sent along with your next question.' : 'Used on this device to follow the conversation.'}</span>{c.provider && <Use out={out.has('messages')} name="earlier messages" disabled={!saved} onChange={() => void flip('messages')} />}</div>
          <ul className="space-y-0.5">{c.recent.slice(-6).map((m) => <li key={m.id}><button type="button" onClick={() => jump(m.id)} className="block w-full truncate rounded-lg px-2 py-1 text-left text-[12.5px] hover:bg-surface-2"><span className="font-medium">{m.role === 'user' ? 'You' : 'Bobo'}</span> {shorten(plainText(m.text).replace(/\s+/g, ' '), 90)}</button></li>)}</ul>
        </Part>
        <Part title="Earlier chats used">
          {recalled.length ? <ul className="space-y-2">{recalled.map((r) => <li key={r.conversationId} className="flex items-center gap-2"><span className="min-w-0 flex-1"><button type="button" disabled={past[r.conversationId] === '(deleted)'} onClick={() => void useChat.getState().openConversation(r.conversationId)} className="block max-w-full truncate text-left text-[13px] enabled:hover:underline">{past[r.conversationId] ?? r.title}</button><span className="block text-[11.5px] text-muted">{r.why}</span></span><Use out={out.has(`conv:${r.conversationId}`)} name={r.title} disabled={!saved} onChange={() => void flip(`conv:${r.conversationId}`)} /></li>)}</ul> : <p className="text-[12.5px] text-muted">{settings.chatRecall ? 'None. Ask about “the previous report” or an earlier chat and Bobo looks there.' : 'Looking in earlier chats is off in Settings.'}</p>}
        </Part>
        <Part title={`Memories (${c.memories.length})`}>
          {c.memories.length ? <ul className="space-y-1.5">{c.memories.map((m) => <li key={m.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 text-[12.5px]"><span className="block text-muted">{m.key}</span><span className="block break-words">{m.value}</span></span><Use out={m.out} name={m.key} disabled={!saved} onChange={() => void flip(`memory:${m.id}`)} /></li>)}</ul> : <p className="text-[12.5px] text-muted">Bobo hasn’t been asked to remember anything.</p>}
          <p className="mt-2 text-[11.5px] text-muted">{c.provider && c.share ? 'These may be sent to your AI provider with a question.' : 'These stay on this device.'} <Link to="/settings?s=memory" onClick={() => useChat.getState().setView('closed')} className="text-accent underline underline-offset-2">Manage memories</Link></p>
        </Part>
        <Part title="Usage"><dl>
          {c.provider ? <>
            <Line k="Model" v={c.model} /><Line k="Context size" v={window_ ? `${window_.toLocaleString()} tokens` : 'Not known for this model'} />
            <Line k="Next request" v={`About ${c.approx.toLocaleString()} tokens, plus your question`} />
            <Line k="Last request" v={u?.total ? `${u.total.toLocaleString()} tokens, counted by the provider${u.input !== undefined && u.output !== undefined ? ` (${u.input.toLocaleString()} in, ${u.output.toLocaleString()} out)` : ''}` : u ? 'The provider didn’t report a count' : 'None in this chat yet'} />
            <Line k="Left out" v={trimLine(c)} /></> : <Line k="Answers" v="Made on this device. No tokens are used." />}
        </dl>
          {share !== null && <div role="meter" aria-label="Share of the context size used by the last request" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className={cx('h-full rounded-full', share > 80 ? 'bg-[#c4808f]' : 'bg-accent')} style={{ width: `${Math.max(1, share)}%` }} /></div>}
          {share !== null && share > 80 && <p role="alert" className="mt-1.5 text-[12px] text-[#b4506a]">This chat is close to the model’s limit. Start a new chat or leave some files out.</p>}
          {c.provider && !c.shareFiles && c.files.length > 0 && <p className="mt-2 text-[11.5px] text-muted">Your provider can’t read these files: that is off in Settings → Assistant.</p>}
        </Part>
      </div>}
    </div>
  )
}
