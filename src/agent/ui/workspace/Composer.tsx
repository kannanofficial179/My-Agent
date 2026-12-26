import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { FileImage, FilePlus2, FileSpreadsheet, FileText, FolderOpen, Layers, Mic, MicOff, Plus, Presentation, SendHorizontal, Square, Table2, Upload, Wrench, X } from 'lucide-react'
import { cx } from '@/components/ui'
import { ACCEPT } from '@/files/extract'
import { dropFile, useFiles } from '@/files/store'
import { useApp } from '@/store/app'
import { isListening, speak, startListening, stopListening, stopSpeaking, sttSupported } from '../../voice'
import { useChat } from '../chatStore'
import { FileChip } from './FileCard'
import { HobbayFiles } from './HobbayFiles'

/** Things Bobo can really do, as a start to a sentence. Each one runs through the same actions as typing it. */
const TOOLS = ['Create a note: ', 'Show my tasks', 'Remind me to ', 'Start a 25 minute focus session', 'Play my favourite music', 'What files are in this chat?']

function PlusMenu({ full, onPick, onText, onHobbay, onClose }: { full: boolean; onPick: (accept: string) => void; onText: (t: string) => void; onHobbay: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null); const [tools, setTools] = useState(false)
  useEffect(() => { ref.current?.querySelector<HTMLButtonElement>('button')?.focus() }, [tools])
  useEffect(() => {
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[data-plus]')) onClose() }
    document.addEventListener('pointerdown', out); return () => document.removeEventListener('pointerdown', out)
  }, [onClose])
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); onClose(); return }
    if (!/^Arrow(Up|Down)$/.test(e.key)) return
    e.preventDefault(); const b = [...ref.current!.querySelectorAll('button')]; b[(b.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus()
  }
  const Item = ({ icon, children, run, keep }: { icon: ReactNode; children: ReactNode; run: () => void; keep?: boolean }) => <button type="button" role="menuitem" onClick={() => { run(); if (!keep) onClose() }} className="flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-left text-[13.5px] hover:bg-surface-2 focus-visible:bg-surface-2"><span className="text-accent">{icon}</span>{children}</button>
  return (
    <motion.div ref={ref} role="menu" aria-label="Add to this chat" onKeyDown={keys} initial={{ opacity: 0, y: 10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.16 }}
      className="absolute bottom-[calc(100%+8px)] left-0 z-10 max-h-[min(460px,62dvh)] w-[min(270px,calc(100vw-40px))] origin-bottom-left overflow-y-auto rounded-3xl border border-line chat-solid p-1.5 shadow-2xl">
      {tools ? <>{TOOLS.map((t) => <Item key={t} icon={<Wrench size={16} />} run={() => onText(t)}>{t.replace(/[: ]+$/, '')}</Item>)}</> : <>
        <Item icon={<FileImage size={17} />} run={() => onPick(ACCEPT.image)}>Upload image</Item>
        <Item icon={<Upload size={17} />} run={() => onPick(ACCEPT.document)}>Upload document</Item>
        <Item icon={<FileSpreadsheet size={17} />} run={() => onPick(ACCEPT.spreadsheet)}>Upload spreadsheet</Item>
        <Item icon={<FolderOpen size={17} />} run={onHobbay}>Add from Hobbay files</Item>
        <hr className="mx-3 my-1.5 border-line" />
        <Item icon={<FilePlus2 size={17} />} run={() => onText('Create a Word document about ')}>Create document</Item>
        <Item icon={<Table2 size={17} />} run={() => onText('Create an Excel spreadsheet with sample expense data')}>Create spreadsheet</Item>
        <Item icon={<Presentation size={17} />} run={() => onText('Create a presentation about ')}>Create presentation</Item>
        <hr className="mx-3 my-1.5 border-line" />
        <Item icon={<Layers size={17} />} run={() => { if (!full) useChat.getState().setView('full'); setTimeout(() => window.dispatchEvent(new Event('open-context')), full ? 0 : 350) }}>Add or remove context</Item>
        <Item icon={<Wrench size={17} />} keep run={() => setTools(true)}>Hobbay tools</Item></>}
    </motion.div>
  )
}

export function Composer({ full }: { full: boolean }) {
  const typing = useChat((s) => s.typing); const draft = useChat((s) => s.draft); const cid = useChat((s) => s.conversationId); const settings = useApp((s) => s.settings)
  const waiting = useFiles((s) => s.files).filter((f) => f.origin === 'upload' && !f.messageId)
  const [text, setText] = useState(''); const [edit, setEdit] = useState<string>(); const [plus, setPlus] = useState(false); const [picker, setPicker] = useState(false); const [listening, setListening] = useState(false); const [voiceMsg, setVoiceMsg] = useState(''); const [after, setAfter] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null); const file = useRef<HTMLInputElement>(null); const button = useRef<HTMLButtonElement>(null)
  // the cursor arrives with the text: moved even one frame later, it would undo a selection made in between
  const [placed, setPlaced] = useState(0); const put = (t: string) => { setText(t); setPlaced((n) => n + 1) }
  useLayoutEffect(() => { const el = input.current; if (placed && el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } }, [placed])
  useEffect(() => { const t = input.current; if (t) { t.style.height = 'auto'; if (text) t.style.height = `${Math.min(t.scrollHeight, full ? 220 : 144)}px` } }, [text, full])
  useEffect(() => { if (draft) { put(draft.text); setEdit(draft.edit); useChat.getState().setDraft(null) } }, [draft])
  // an edit belongs to the chat it was started in
  useEffect(() => { setEdit(undefined) }, [cid])
  useEffect(() => { const h = (e: Event) => void submit(undefined, (e as CustomEvent<string>).detail); window.addEventListener('chat-say', h); return () => window.removeEventListener('chat-say', h) })
  useEffect(() => () => { stopListening(); stopSpeaking() }, [])
  // Voice conversation: what you say is sent, the reply is spoken back, and if the assistant asked a question
  // ("Which song?", "AM or PM?", "Do it?") the microphone opens again by itself so you can just answer.
  const listen = () => {
    setVoiceMsg(''); setListening(true)
    startListening({ lang: settings.agentLang, onText: (t, final) => { setText(t); if (final) { setListening(false); void submit(undefined, t, true) } }, onEnd: () => setListening(false), onError: (m) => { setVoiceMsg(m); setListening(false) } })
  }
  const submit = async (e?: FormEvent, override?: string, viaVoice = false) => {
    e?.preventDefault(); const v = (override ?? text).trim(); const chat = useChat.getState(); if (!v && !waiting.length) return
    // sent while an answer is still being finished: it waits in the box and goes by itself, instead of the key doing nothing
    if (chat.typing) { if (override === undefined) setAfter(true); return }
    setAfter(false)
    if (override === undefined || viaVoice) setText(''); setVoiceMsg(''); const id = edit; setEdit(undefined)
    const r = id && override === undefined ? await chat.resend(id, v) : await chat.send(v, viaVoice ? 'voice' : 'chat')
    if (!r || r.signal) return
    if (viaVoice || settings.agentSpeak) {
      const lines = r.text.split(String.fromCharCode(10)); const asks = !!r.pendingConfirm || lines[0].trim().endsWith('?') || /\?\s*$/.test(r.text.trim())
      const spoken = lines.length > 2 && /^\s*1[.)]/.test(lines[1]) ? `${lines[0]} ${lines.length - 1} options are on screen.` : r.text
      speak(spoken, settings.agentLang, () => { if (viaVoice && asks) listen() })
    }
  }
  useEffect(() => { if (after && !typing) { setAfter(false); void submit() } })
  useEffect(() => { setAfter(false) }, [cid])
  const mic = () => { if (isListening()) { stopListening(); stopSpeaking(); setListening(false); return } stopSpeaking(); listen() }
  const add = (list: FileList | File[] | null) => { const files = [...(list ?? [])]; if (files.length) void useChat.getState().attachFiles(files) }
  return (
    <div className={cx('relative', full && 'mx-auto w-full max-w-[820px]')}>
      {voiceMsg && <div role="alert" className="mx-3 mb-1 rounded-xl bg-[#c4808f]/12 px-3 py-1.5 text-[12px]">{voiceMsg}</div>}
      {after && typing && <div role="status" className="mx-3 mb-1.5 text-[12.5px] text-muted">Goes out as soon as this answer is finished.</div>}
      {edit && <div role="status" className="mx-3 mb-1.5 flex items-center gap-2 text-[12.5px] text-muted">Editing your message. Everything after it will be replaced; actions already done stay done.<button type="button" onClick={() => { setEdit(undefined); setText('') }} aria-label="Stop editing" className="grid h-7 w-7 place-items-center rounded-full hover:bg-surface-2"><X size={14} /></button></div>}
      <form onSubmit={(e) => void submit(e)} aria-label="New message" className={cx('p-2.5 pb-[max(10px,env(safe-area-inset-bottom))]', full ? 'px-3' : 'border-t border-line')}>
        <div className={cx(full && 'rounded-[26px] border border-line bg-surface p-1.5 shadow-lg focus-within:border-accent/60')}>
          {waiting.length > 0 && <div className="mb-2 flex max-h-[180px] flex-wrap gap-1.5 overflow-y-auto p-1" aria-label="Files to send" role="group">{waiting.map((f) => <FileChip key={f.id} f={f} onRemove={() => void dropFile(f.id)} />)}</div>}
          <div className="relative flex items-end gap-1.5">
            <button ref={button} data-plus type="button" aria-label="Add files and more" aria-haspopup="menu" aria-expanded={plus} onClick={() => setPlus(!plus)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><Plus size={19} className={cx('transition-transform duration-200', plus && 'rotate-45')} /></button>
            {plus && <PlusMenu full={full} onClose={() => { setPlus(false); button.current?.focus() }} onHobbay={() => setPicker(true)} onText={put} onPick={(accept) => { if (file.current) { file.current.accept = accept; file.current.click() } }} />}
            <textarea ref={input} rows={1} value={text} onChange={(e) => { setText(e.target.value); setAfter(false) }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
              onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); add(f.map((x) => (/^image\.\w+$/.test(x.name) ? new File([x], `Pasted picture.${x.type.split('/')[1] || 'png'}`, { type: x.type }) : x))) } }}
              aria-label="Message the assistant" placeholder={listening ? 'Listening…' : waiting.length ? 'Ask about the file, or just send it' : 'Ask me anything'} enterKeyHint="send" autoComplete="off" className={cx('min-h-[42px] min-w-0 flex-1 resize-none overflow-y-auto px-3 py-2.5 text-[15px] leading-[1.35] outline-none', full ? 'max-h-[220px] bg-transparent' : 'max-h-36 rounded-[21px] border border-line bg-bg focus:border-accent')} />
            {sttSupported() ? <button type="button" onClick={mic} aria-label={listening ? 'Stop listening' : 'Start voice input'} aria-pressed={listening} title="Speak to the assistant (uses your browser’s speech service)" className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-full', listening ? 'animate-pulse bg-[#c4808f] text-white' : 'text-muted hover:bg-surface-2 hover:text-ink')}>{listening ? <MicOff size={17} /> : <Mic size={17} />}</button> : null}
            {typing
              ? <button key="stop" type="button" onClick={() => { stopSpeaking(); useChat.getState().stop() }} aria-label="Stop" title="Stop" className="send-swap grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-bg transition active:scale-95"><Square size={14} fill="currentColor" /></button>
              : <button key="send" type="submit" aria-label="Send message" disabled={!text.trim() && !waiting.length} className="send-swap grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-bg disabled:opacity-40"><SendHorizontal size={17} /></button>}
          </div>
        </div>
      </form>
      <input ref={file} type="file" multiple hidden data-testid="file-input" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      {picker && createPortal(<HobbayFiles onClose={() => setPicker(false)} onPick={(f) => { setPicker(false); add(f) }} />, document.body)}
    </div>
  )
}
/** Files dropped anywhere on the chat are added to the next message. */
export function useDrop() {
  const [over, setOver] = useState(false); const depth = useRef(0); const has = (e: React.DragEvent) => [...e.dataTransfer.types].includes('Files')
  return { over, on: { onDragEnter: (e: React.DragEvent) => { if (has(e)) { e.preventDefault(); depth.current++; setOver(true) } }, onDragOver: (e: React.DragEvent) => { if (has(e)) e.preventDefault() }, onDragLeave: (e: React.DragEvent) => { if (has(e) && --depth.current <= 0) { depth.current = 0; setOver(false) } }, onDrop: (e: React.DragEvent) => { if (!has(e)) return; e.preventDefault(); depth.current = 0; setOver(false); void useChat.getState().attachFiles([...e.dataTransfer.files]) } } }
}
export const DropHint = () => <div data-testid="drop-hint" className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-3xl border-2 border-dashed border-accent/60 bg-surface/90 text-[15px] font-medium"><span className="flex items-center gap-2"><FileText size={18} aria-hidden />Drop to add to this chat</span></div>
