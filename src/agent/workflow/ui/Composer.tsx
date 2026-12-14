import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import type { Workflow } from '@/db/types'
import { Button, Card } from '@/components/ui'
import { mergeWhen, parseTimeAnswer, type ParsedWhen } from '../../nlp/dates'
import { llmEnabled } from '../../llm'
import { isOnline } from '../../online'
import { engine } from '../engine'
import { readEdit, rememberDraft } from '../flow'
import { planWithModel } from '../llmPlan'
import { changeWorkflow } from '../model'
import { parseWorkflow, type Draft } from '../nl'
import { emptyWorkflow, findTemplate, fromTemplate } from '../templates'
import { DraftPreview } from './DraftPreview'
import { ProviderStatus, type Provider } from './ProviderStatus'
import { inputClass } from './shared'

const EXAMPLES = ['Every morning at 6 AM, remind me to drink water and exercise', 'When I add a high-priority task, remind me before its deadline', 'Every night at 10 PM, ask me to review my day', 'If I complete all my daily routines, congratulate me']
/** The request and its draft survive leaving the page, for example to fix the provider in Settings. */
const KEEP = 'hobbay-composer'
const kept = (): { text?: string; draftId?: string } => { try { return JSON.parse(localStorage.getItem(KEEP) ?? '{}') as { text?: string; draftId?: string } } catch { return {} } }
const fromParsed = (d: Draft): Workflow => ({ ...emptyWorkflow(d.name, d.trigger), description: d.description, steps: d.steps })

/** Describe a goal → a saved draft with a preview. Nothing is switched on from here. */
export function Composer() {
  const nav = useNavigate()
  const [text, setText] = useState(() => kept().text ?? ''); const [answer, setAnswer] = useState('')
  const [ask, setAsk] = useState<{ question: string; when: ParsedWhen } | null>(null)
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Workflow | null>(null)
  const [restoring, setRestoring] = useState(() => !!kept().draftId)
  const [provider, setProvider] = useState<Provider | null>(null)
  const [localOnly, setLocalOnly] = useState(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => {
    const id = kept().draftId; let on = true
    if (id) void engine.get(id).then((w) => { if (!on) return; if (w?.draft) setDraft(w); else setText(''); setRestoring(false) })
    return () => { on = false; request.current?.abort() }
  }, [])
  useEffect(() => {
    if (restoring) return                                      // don't overwrite what is still being read back
    try { localStorage.setItem(KEEP, JSON.stringify({ text, draftId: draft?.id })) } catch { /* private mode */ }
  }, [text, draft?.id, restoring])
  // the list below can discard or activate the same draft
  const draftId = draft?.id
  useEffect(() => (draftId ? engine.subscribe(() => { void engine.get(draftId).then((w) => setDraft((cur) => (cur?.id !== draftId ? cur : w?.draft ? w : null))) }) : undefined), [draftId])

  const keep = async (w: Workflow) => {
    const r = await engine.save(w); if (!r.ok) { setMessage(r.errors.join(' ')); return null }
    setDraft(r.workflow); await rememberDraft(r.workflow.id); return r.workflow
  }
  /** Ask the provider for a plan of `said`; `into` is the local draft it may improve. False when none is set up. */
  const askAi = async (said: string, into: Workflow | null, again = false) => {
    if (!llmEnabled()) return false
    if (!isOnline()) { setProvider({ state: 'offline', message: 'Your AI provider needs a connection. Retry once you’re back online.' }); return true }
    request.current?.abort(); const ctl = (request.current = new AbortController())
    setProvider({ state: again ? 'retrying' : 'checking' })
    const planned = await planWithModel(said, undefined, { signal: ctl.signal })
    if (ctl.signal.aborted) return true
    if (planned?.ok) { await keep(into ? { ...planned.workflow, id: into.id, createdAt: into.createdAt } : planned.workflow); setProvider({ state: 'ok' }); return true }
    setProvider({ state: 'failed', message: planned?.message ?? 'It could not be used.' }); return true
  }

  const build = async (when?: ParsedWhen) => {
    const said = text.trim(); if (!said) return
    setMessage(''); setProvider(null); setDraft(null); setBusy(true)
    try {
      const r = parseWorkflow(said, new Date(), { when })
      if (r.status === 'ready') { setAsk(null); await keep(fromParsed(r.draft)); return }
      if (r.status === 'ask') { setAsk({ question: r.missing === 'ampm' ? `Did you mean ${r.when.ambiguousHour} AM or ${r.when.ambiguousHour} PM?` : 'What time should it run?', when: r.when }); return }
      const tpl = findTemplate(said.replace(/^(create|make|build)( me)?/i, ''))
      if (tpl) { await keep(fromTemplate(tpl)); return }
      // what this device can work out comes first, so there is something to edit whatever the provider does
      const partial = parseWorkflow(said, new Date(), { when, lenient: true })
      const local = partial.status === 'ready' ? await keep(fromParsed(partial.draft)) : null
      const asked = !localOnly && (await askAi(said, local))
      if (!local && (r.status === 'error' || !asked)) setMessage(r.status === 'error' ? r.message : 'Say when it should happen, for example “Every day at 8 AM, show my tasks”. You can also start from a template or an empty workflow.')
    } finally { setBusy(false) }
  }
  const retry = () => void askAi(text.trim(), draft, true)
  const useLocal = () => { request.current?.abort(); setLocalOnly(true); setProvider(null) }
  const discard = async () => { if (!draft) return; const id = draft.id; setDraft(null); setProvider(null); await engine.remove(id) }

  /** Follow-ups on the draft that is showing. Returns what to say back. */
  const change = async (words: string): Promise<string> => {
    const t = words.toLowerCase().replace(/[.!]+$/, '').trim()
    if (/^(try|retry)( again)?( now)?$/.test(t)) { if (!llmEnabled()) return 'No AI provider is set up.'; setLocalOnly(false); retry(); return '' }
    if (/^(use |continue (in |with )?)?(local( mode| creation)?|without ai)$/.test(t)) { useLocal(); return 'Continuing on this device only.' }
    if (/^(save|keep)( (it|this|the draft))?$/.test(t)) return 'It is saved as a draft.'
    if (/^(discard|delete|cancel) (it|this|the draft)$/.test(t)) { await discard(); return '' }
    const edit = draft && readEdit(t, draft, new Date())
    if (!edit) return 'I can change the time, add or remove a step, or rename it. For anything else, open it in the editor.'
    if ('error' in edit) return edit.error
    return (await keep(changeWorkflow(draft, edit.change))) ? edit.note : ''
  }
  const reply = () => {
    const t = parseTimeAnswer(answer, new Date())
    if (!t.time && t.ambiguousHour === undefined) { setMessage('I didn’t catch the time. Try “7 AM”.'); return }
    setAnswer(''); void build(mergeWhen(ask!.when, t))
  }

  return (
    <Card className="mb-6 p-4 sm:p-5">
      <form onSubmit={(e) => { e.preventDefault(); setAsk(null); void build() }}>
        <label htmlFor="goal" className="flex items-center gap-2 text-[15px] font-semibold"><Sparkles size={16} className="text-accent" />What should happen?</label>
        <textarea id="goal" rows={2} value={text} onChange={(e) => { setText(e.target.value); setAsk(null) }} placeholder="Every Sunday at 6 PM, analyze my weekly progress and prepare a summary" className={`${inputClass} mt-2 resize-y`} />
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" type="button" onClick={async () => { const w = emptyWorkflow('New automation'); const r = await engine.save(w); if (r.ok) nav(`/workflows/${w.id}`); else setMessage(r.errors.join(' ')) }}>Start empty</Button>
          <Button variant="primary" type="submit" disabled={!text.trim() || busy}>Create draft</Button>
        </div>
      </form>
      {ask && (
        <form className="mt-3 rounded-2xl bg-surface-2 p-3" onSubmit={(e) => { e.preventDefault(); reply() }}>
          <label htmlFor="goal-answer" className="text-[13px] font-medium">{ask.question}</label>
          <div className="mt-2 flex gap-2"><input id="goal-answer" autoFocus value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="7 AM" className={inputClass} /><Button type="submit">OK</Button></div>
        </form>
      )}
      {message && <p role="alert" className="mt-3 text-[13px] text-bad">{message}</p>}
      {provider && <ProviderStatus status={provider} hasDraft={!!draft} onRetry={retry} onCancel={useLocal} onLocal={useLocal} />}
      {draft && <DraftPreview w={draft} onChange={change} onDiscard={() => void discard()} />}
      {!text && !draft && <div className="mt-3 text-[12.5px] text-muted">Try: {EXAMPLES.map((e, i) => <span key={e}>{i > 0 && ' · '}<button type="button" className="underline-offset-2 hover:text-ink hover:underline" onClick={() => setText(e)}>{e}</button></span>)}</div>}
    </Card>
  )
}
