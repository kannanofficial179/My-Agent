import { useMemo, useState } from 'react'
import { Copy, FileDown, Share2, Smartphone } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import type { ChatMessage, Conversation } from '@/db/types'
import { fileName, render, toText } from '@/files/create'
import { shorten } from '@/files/facts'
import { useFiles } from '@/files/store'
import type { Format } from '@/files/types'
import { plainText } from '@/lib/markdown'
import { fromFiles } from '@/share/serialize'
import { useShareAction } from '@/share/ui/ShareButton'
import { useChat } from '../chatStore'
import { saveBlob } from './FileCard'
import { Markdown } from './Markdown'

/** The chosen messages as Markdown: who said what and when, and the names of files. Settings, keys, memories and what is in the files are never part of it. */
export function transcript(title: string, messages: ChatMessage[], nameOf: (id: string) => string | undefined): string {
  return `# ${title}\n\n${messages.map((m) => `**${m.role === 'user' ? 'You' : 'Bobo'}** · ${new Date(m.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}\n\n${m.text.replace(/^(#{1,4}) /gm, '$1## ').trim()}${m.files?.length ? `\n\n*${m.role === 'user' ? 'Files sent' : 'File made'}: ${m.files.map((f) => nameOf(f) ?? 'a file').join(', ')}*` : ''}`).join('\n\n---\n\n')}\n`
}
export function ShareDialog({ chat, messages, onClose }: { chat: Pick<Conversation, 'title' | 'titleEdited'>; messages: ChatMessage[]; onClose: () => void }) {
  const all = useMemo(() => messages.filter((m) => m.id !== 'welcome'), [messages]); const [on, setOn] = useState(() => new Set(all.map((m) => m.id))); const [step, setStep] = useState<'pick' | 'preview'>('pick'); const [busy, setBusy] = useState(''); const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const files = useFiles((s) => s.files); const { enabled, share } = useShareAction()
  // an automatic name repeats the first message, so it goes only where that message goes
  const first = all.find((m) => m.role === 'user'); const title = chat.titleEdited || !first || on.has(first.id) ? chat.title : 'Chat with Bobo'
  const picked = all.filter((m) => on.has(m.id)); const md = useMemo(() => transcript(title, picked, (id) => files.find((f) => f.id === id)?.name), [title, picked, files])
  const run = async (name: string, work: () => Promise<string | void>) => { setBusy(name); setSaid(null); try { const t = await work(); if (t) setSaid({ ok: true, text: t }) } catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) setSaid({ ok: false, text: `That didn’t work: ${e instanceof Error ? e.message : String(e)}` }) } finally { setBusy('') } }
  const make = (f: Format) => render({ title, markdown: md }, f); const save = (f: Format) => run(f, async () => { const name = fileName(title, f); saveBlob(await make(f), name); return `Saved ${name}.` }); const file = async () => { const b = await make('pdf'); return new File([b], fileName(title, 'pdf'), { type: b.type }) }
  const none = !picked.length || !!busy
  return (
    <Modal open onClose={onClose} title="Share or export" wide>
      <p className="mb-3 text-[13px] text-muted">Only the messages you choose are included. No link is made and nothing is uploaded: you get a copy to keep or send yourself.</p>
      {step === 'pick' ? <>
        <div className="mb-1.5 flex items-center justify-between text-[13px]"><span>{picked.length} of {all.length} messages</span><button type="button" onClick={() => setOn(picked.length === all.length ? new Set() : new Set(all.map((m) => m.id)))} className="rounded-full px-2.5 py-1 font-medium text-accent hover:bg-surface-2">{picked.length === all.length ? 'Choose none' : 'Choose all'}</button></div>
        <ul className="max-h-[40dvh] space-y-0.5 overflow-y-auto rounded-2xl border border-line p-1.5">{all.map((m) => <li key={m.id}><label className="flex cursor-pointer gap-2.5 rounded-xl px-2 py-1.5 hover:bg-surface-2"><input type="checkbox" checked={on.has(m.id)} onChange={() => setOn((s) => { const n = new Set(s); if (!n.delete(m.id)) n.add(m.id); return n })} className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" /><span className="min-w-0 text-[13px]"><span className="font-medium">{m.role === 'user' ? 'You' : 'Bobo'}</span> <span className="text-ink/75">{shorten(plainText(m.text).replace(/\s+/g, ' ') || 'Files', 110)}</span></span></label></li>)}</ul>
      </> : <div data-testid="share-preview" className="max-h-[42dvh] overflow-y-auto rounded-2xl border border-line bg-surface p-4 text-[13.5px]"><Markdown text={md} /></div>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={() => setStep(step === 'pick' ? 'preview' : 'pick')} disabled={!picked.length}>{step === 'pick' ? 'Preview' : 'Back to messages'}</Button>
        <Button disabled={none} icon={<Copy size={15} />} onClick={() => void run('copy', async () => { await navigator.clipboard.writeText(toText(md)); return 'Copied.' })}>Copy text</Button>
        <Button disabled={none} icon={<FileDown size={15} />} onClick={() => void save('pdf')}>{busy === 'pdf' ? 'Preparing…' : 'PDF'}</Button>
        <Button disabled={none} icon={<FileDown size={15} />} onClick={() => void save('md')}>Markdown</Button>
        <Button disabled={none} icon={<FileDown size={15} />} onClick={() => void save('txt')}>Text</Button>
        {'share' in navigator && <Button disabled={none} icon={<Share2 size={15} />} onClick={() => void run('send', async () => { const f = await file(); if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title }); else await navigator.share({ title, text: toText(md) }) })}>Send with another app</Button>}
        {enabled && <Button disabled={none} icon={<Smartphone size={15} />} onClick={() => void run('near', async () => { const f = await file(); onClose(); useChat.getState().setView('closed'); await share(() => fromFiles([f])) })}>Nearby device</Button>}
      </div>
      {said && <p role={said.ok ? 'status' : 'alert'} className={`mt-2.5 text-[13px] ${said.ok ? 'text-[#4f8a6a]' : 'text-[#b4506a]'}`}>{said.text}</p>}
    </Modal>
  )
}
