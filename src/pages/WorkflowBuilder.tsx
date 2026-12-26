import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, BookmarkPlus, Plus, Trash2, X } from 'lucide-react'
import type { Workflow, WorkflowStep } from '@/db/types'
import { Button, Card, Modal, PageHeader, Segmented, PageLoader, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { newId } from '@/lib/game'
import { dateKey } from '@/pa/logic'
import { previewLines } from '@/agent/workflow/model'
import { capability, cleanParams, missingFields, stepLabel } from '@/agent/workflow/capabilities'
import { engine, validateWorkflow } from '@/agent/workflow/engine'
import { TRIGGER_NODE, connect, disconnect, isLinear, removeStep, type Point } from '@/agent/workflow/graph'
import { TEMPLATES, fromTemplate, toTemplate } from '@/agent/workflow/templates'
import { BLOCK_GROUPS, type Block } from '@/agent/workflow/ui/blocks'
import { Canvas } from '@/agent/workflow/ui/Canvas'
import { StepFields, TriggerEditor } from '@/agent/workflow/ui/editors'
import { BLOCK_TYPE, GAP, NODE_H, positions } from '@/agent/workflow/ui/positions'
import { Label, inputClass } from '@/agent/workflow/ui/shared'

const MAX_STEPS = 12
/** Edits that have not been saved yet, kept for this session so the phone's Back button doesn't throw them away. */
const unsavedKey = (id: string) => `hobbay-wf-unsaved:${id}`
function readUnsaved(x: Workflow): Partial<Workflow> | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(unsavedKey(x.id)) ?? 'null') as { base: number; edits: Partial<Workflow> } | null
    return kept?.base === x.updatedAt ? kept.edits : null      // saved somewhere else since: the stored one wins
  } catch { return null }
}
const dropUnsaved = (id: string) => { try { sessionStorage.removeItem(unsavedKey(id)) } catch { /* private mode */ } }
/** The first step has nothing to follow, which is not the same as “run regardless”: restore its link before moving it. */
const linked = (steps: WorkflowStep[]) => steps.map((s, i) => (i === 0 ? { ...s, dependsOn: ['previous'] } : s))
/** Each step follows the one before it, unless it was marked to run regardless. */
const chain = (steps: WorkflowStep[]) => steps.map((s, i) => ({ ...s, dependsOn: i === 0 || !s.dependsOn.length ? [] : [steps[i - 1].id] }))

function Palette({ onAdd }: { onAdd: (b: Block) => void }) {
  return (
    <aside aria-label="Workflow blocks" className="hide-scrollbar flex min-w-0 gap-4 overflow-x-auto xl:max-h-[min(66dvh,620px)] xl:flex-col xl:gap-3 xl:overflow-y-auto">
      {BLOCK_GROUPS.map((g) => (
        <div key={g.name} className="shrink-0">
          <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{g.name}</h3>
          <div className="flex gap-1.5 xl:flex-col xl:gap-1">
            {g.blocks.map((b) => (
              <button key={b.id} type="button" title={g.hint} draggable={!!b.steps} onDragStart={(e) => { e.dataTransfer.setData(BLOCK_TYPE, b.id); e.dataTransfer.effectAllowed = 'copy' }} onClick={() => onAdd(b)}
                className="whitespace-nowrap rounded-xl border border-line px-3 py-2 text-left text-[12.5px] transition hover:border-accent hover:bg-surface-2">{b.label}</button>
            ))}
          </div>
          {g.hint && <p className="mt-1 text-[11px] text-muted">{g.hint}</p>}
        </div>
      ))}
    </aside>
  )
}

/** Which steps this one waits for, editable without the mouse. */
function Links({ w, s, onSteps }: { w: Workflow; s: WorkflowStep; onSteps: (steps: WorkflowStep[]) => void }) {
  const others = w.steps.filter((x) => x.id !== s.id && !s.dependsOn.includes(x.id) && connect(w.steps, x.id, s.id))
  const name = (id: string) => { const x = w.steps.find((y) => y.id === id); return x ? stepLabel(x) : id }
  return (
    <div className="space-y-2">
      <div className="text-[12.5px] font-medium text-muted">Runs after</div>
      {!s.dependsOn.length && <p className="text-[12.5px]">The trigger</p>}
      {s.dependsOn.map((d) => <div key={d} className="flex items-center gap-2 text-[12.5px]"><span className="min-w-0 flex-1 truncate">{name(d)}</span><button type="button" aria-label={`Stop running after ${name(d)}`} onClick={() => onSteps(disconnect(w.steps, d, s.id))} className="rounded p-1 text-muted hover:text-bad"><X size={13} /></button></div>)}
      {others.length > 0 && <select aria-label="Also run after" className={inputClass} value="" onChange={(e) => { const next = connect(w.steps, e.target.value, s.id); if (next) onSteps(next) }}><option value="">Add a step to wait for…</option>{others.map((o) => <option key={o.id} value={o.id}>{stepLabel(o)}</option>)}</select>}
      {s.dependsOn.length > 1 && <Label text="Run when"><select className={inputClass} value={s.join ?? 'all'} onChange={(e) => onSteps(w.steps.map((x) => (x.id === s.id ? { ...x, join: e.target.value === 'any' ? 'any' : undefined } : x)))}><option value="all">All of them finished</option><option value="any">Any one of them finished</option></select></Label>}
    </div>
  )
}

export default function WorkflowBuilder() {
  const { id, templateId } = useParams()
  const nav = useNavigate()
  const myTemplates = useApp((s) => s.settings.savedTemplates); const patchSettings = useApp((s) => s.patchSettings)
  const [w, setW] = useState<Workflow | null>(null)
  const [missing, setMissing] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [saved, setSaved] = useState('')
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<'canvas' | 'list'>('canvas')
  const [selected, setSelected] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false); const [restored, setRestored] = useState(false)

  // a template being previewed is only a copy in memory until it is used
  useEffect(() => {
    let on = true
    setSelected(null); setErrors([]); setMissing(false); setDirty(false); setRestored(false)
    if (templateId) {
      const t = [...TEMPLATES, ...(useApp.getState().settings.savedTemplates ?? [])].find((x) => x.id === templateId)
      if (t) setW(fromTemplate(t)); else setMissing(true)
      return
    }
    // after "Use template" the route changes to the saved id: keep what is already on screen
    void engine.get(id!).then((x) => { if (!on) return; if (!x) { setMissing(true); return }
      const kept = readUnsaved(x)
      if (kept) { setDirty(true); setRestored(true) }
      setW((cur) => (cur?.id === x.id ? cur : { ...x, ...kept }))
    })
    return () => { on = false }
  }, [id, templateId])
  useEffect(() => {
    if (!w || !dirty || templateId) return
    const { name, description, trigger, triggerPos, steps, startAt, limits } = w
    try { sessionStorage.setItem(unsavedKey(w.id), JSON.stringify({ base: w.updatedAt, edits: { name, description, trigger, triggerPos, steps, startAt, limits } })) } catch { /* private mode */ }
  }, [w, dirty, templateId])

  if (missing) return <div className="mx-auto max-w-2xl"><PageHeader title="Not found" /><p className="text-sm text-muted">That automation or template no longer exists. <Link className="underline" to="/workflows">Back to automations</Link></p></div>
  if (!w) return <PageLoader label="Opening…" />

  const edit = (patch: Partial<Workflow>) => { setDirty(true); setW((cur) => ({ ...cur!, ...patch })); setSaved(''); setErrors([]) }
  const setSteps = (steps: WorkflowStep[]) => edit({ steps })
  const linear = isLinear(w.steps)
  const setList = (steps: WorkflowStep[]) => setSteps(linear ? chain(steps) : steps)
  const step = w.steps.find((s) => s.id === selected)

  /** New steps follow the selected node, else the last step. Two at once become two branches. */
  const addBlock = (b: Block, at?: Point) => {
    if (b.trigger) { edit({ trigger: b.trigger() }); setSelected(TRIGGER_NODE); return }
    const made = b.steps()
    if (w.steps.length + made.length > MAX_STEPS) { setErrors([`A workflow can have at most ${MAX_STEPS} steps.`]); return }
    const parent = selected === TRIGGER_NODE ? undefined : (step ?? w.steps[w.steps.length - 1])?.id
    const from = parent ? positions(w).get(parent) : undefined
    const placed = w.steps.some((s) => s.pos)
    const added = made.map((s, i): WorkflowStep => ({ ...s, id: `s${newId().slice(0, 8)}`, dependsOn: parent ? [parent] : [], pos: at ? { x: Math.max(0, at.x + i * GAP.x), y: Math.max(0, at.y) } : placed && from ? { x: from.x + i * GAP.x, y: from.y + NODE_H + 54 } : undefined }))
    setSteps([...w.steps, ...added]); setSelected(added[0].id)
  }

  const cleaned = (): Workflow => ({ ...w, name: w.name.trim(), steps: w.steps.map((s) => ({ ...s, params: cleanParams(s.action, s.params) })) })
  const problems = () => [...validateWorkflow(cleaned()), ...w.steps.flatMap(missingFields), ...w.steps.filter((s) => s.unresolved).map((s) => `Set up the step for “${s.unresolved}” first.`)]
  const save = async (patch: Partial<Workflow>, done: string) => {
    setBusy(true)
    try {
      const r = await engine.save({ ...cleaned(), ...patch })
      if (!r.ok) { setErrors(r.errors); return false }
      dropUnsaved(r.workflow.id); setDirty(false); setRestored(false)
      setW(r.workflow); setErrors([]); setSaved(done)
      if (templateId) nav(`/workflows/${r.workflow.id}`, { replace: true })
      return true
    } finally { setBusy(false) }
  }
  // a draft may be incomplete; anything that runs must be complete
  const saveDraft = () => void save({ enabled: false, draft: true }, 'Draft saved.')
  const saveChanges = () => { const e = w.enabled ? problems() : []; if (e.length) { setErrors(e); return }; void save({}, 'Saved.') }
  const openReview = () => { const e = problems(); if (e.length) { setErrors(e); return }; setReview(true) }
  const activate = async () => { setReview(false); if (await save({ enabled: true }, '')) nav('/workflows') }
  const keepAsTemplate = async () => {
    if (!w.steps.length) { setErrors(['Add at least one step first.']); return }
    const t = toTemplate(cleaned())
    await patchSettings({ savedTemplates: [...(myTemplates ?? []).filter((x) => x.name !== t.name), t] }); setSaved(`“${t.name}” is in your saved templates.`)
  }

  const discardEdits = async () => { dropUnsaved(w.id); setDirty(false); setRestored(false); setSelected(null); setErrors([]); const x = await engine.get(w.id); if (x) setW(x) }

  const details = (
    <div className="space-y-3">
      <Label text="Name"><input className={inputClass} maxLength={80} value={w.name} onChange={(e) => edit({ name: e.target.value })} /></Label>
      <Label text="Description"><input className={inputClass} maxLength={300} value={w.description ?? ''} onChange={(e) => edit({ description: e.target.value })} /></Label>
    </div>
  )
  const trigger = (
    <>
      <TriggerEditor t={w.trigger} onChange={(t) => edit({ trigger: t })} />
      <details className="mt-3 text-[13px]" open={!!(w.startAt || w.limits)}>
        <summary className="cursor-pointer text-muted">Start date and limits</summary>
        <div className="mt-2 space-y-3">
          <Label text="Starts on"><input type="date" className={inputClass} value={w.startAt ? dateKey(new Date(w.startAt)) : ''} onChange={(e) => edit({ startAt: e.target.value ? new Date(`${e.target.value}T00:00:00`).getTime() : undefined })} /></Label>
          <Label text="Ends after"><input type="date" className={inputClass} value={w.limits?.endDate ?? ''} onChange={(e) => edit({ limits: { ...w.limits, endDate: e.target.value || undefined } })} /></Label>
          <Label text="Runs per day, at most"><input type="number" min={1} className={inputClass} value={w.limits?.maxRunsPerDay ?? ''} onChange={(e) => edit({ limits: { ...w.limits, maxRunsPerDay: Number(e.target.value) > 0 ? Number(e.target.value) : undefined } })} /></Label>
        </div>
      </details>
    </>
  )

  return (
    <div className={cx('mx-auto', view === 'canvas' ? 'max-w-[1240px]' : 'max-w-2xl')}>
      <Link to={templateId ? '/workflows?t=templates' : '/workflows'} className="mb-3 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"><ArrowLeft size={14} />{templateId ? 'Templates' : 'Automations'}</Link>
      <PageHeader title={templateId ? w.name : w.draft ? 'Draft' : 'Edit automation'} subtitle={templateId ? 'Template preview. Change anything; nothing is saved until you use it.' : w.enabled ? 'This automation is on. Saved changes apply to its next run.' : 'Not running'}
        actions={<Segmented label="Editor view" value={view} onChange={setView} options={[{ value: 'canvas', label: 'Canvas' }, { value: 'list', label: 'List' }]} />} />
      {restored && <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-warn/12 px-4 py-2.5 text-[13px]"><span>These are your changes from before. They aren’t saved yet.</span><Button size="sm" onClick={() => void discardEdits()}>Discard changes</Button></div>}

      {view === 'canvas' ? (
        <div className="grid gap-3 xl:grid-cols-[170px_minmax(0,1fr)_290px]">
          <Palette onAdd={addBlock} />
          <Canvas w={w} selected={selected} onSelect={setSelected} onEdit={() => document.querySelector('[data-testid="config-panel"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} onChange={edit} onDropBlock={(bid, at) => { const b = BLOCK_GROUPS.flatMap((g) => g.blocks).find((x) => x.id === bid); if (b) addBlock(b, at) }} />
          <Card className="h-fit min-w-0 p-4 xl:max-h-[min(66dvh,620px)] xl:overflow-y-auto" data-testid="config-panel">
            {step ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2"><h3 className="min-w-0 truncate text-[14px] font-semibold">{stepLabel(step)}</h3><button type="button" aria-label="Delete this step" onClick={() => { setSelected(null); setSteps(removeStep(w.steps, step.id)) }} className="rounded-lg p-1.5 text-muted hover:text-bad"><Trash2 size={15} /></button></div>
                <StepFields key={step.id} s={step} steps={w.steps} onChange={(n) => setSteps(w.steps.map((x) => (x.id === n.id ? n : x)))} />
                <Links w={w} s={step} onSteps={setSteps} />
              </div>
            ) : selected === TRIGGER_NODE ? <><h3 className="mb-3 text-[14px] font-semibold">Trigger</h3>{trigger}</>
              : <><h3 className="mb-3 text-[14px] font-semibold">About this workflow</h3>{details}<p className="mt-3 text-[12px] text-muted">Select a node to set it up.</p></>}
          </Card>
        </div>
      ) : (
        <>
          <Card className="mb-4 p-4">{details}</Card>
          <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted">Trigger</h2>
          <Card className="mb-4 p-4">{trigger}</Card>
          <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted">Actions</h2>
          {!linear && <p className="mb-2 text-[12.5px] text-muted">This workflow has branches, so its order is changed on the canvas.</p>}
          <ol className="space-y-2">
            {w.steps.map((s, i) => (
              <li key={s.id}>
                <Card className="p-4" data-testid="builder-step">
                  <div className="mb-3 flex items-center gap-2">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold">{i + 1}</span>
                    <span className="line-clamp-2 min-w-0 flex-1 break-words text-[14px] font-medium">{stepLabel(s)}</span>
                    {linear && <>
                      <button type="button" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => { const a = linked(w.steps); [a[i], a[i - 1]] = [a[i - 1], a[i]]; setSteps(chain(a)) }} className="rounded-lg p-1.5 text-muted hover:text-ink disabled:opacity-30"><ArrowUp size={15} /></button>
                      <button type="button" aria-label={`Move step ${i + 1} down`} disabled={i === w.steps.length - 1} onClick={() => { const a = linked(w.steps); [a[i], a[i + 1]] = [a[i + 1], a[i]]; setSteps(chain(a)) }} className="rounded-lg p-1.5 text-muted hover:text-ink disabled:opacity-30"><ArrowDown size={15} /></button>
                    </>}
                    <button type="button" aria-label={`Remove step ${i + 1}`} onClick={() => setList(removeStep(w.steps, s.id))} className="rounded-lg p-1.5 text-muted hover:text-bad"><Trash2 size={15} /></button>
                  </div>
                  <StepFields s={s} steps={w.steps} onChange={(n) => setList(w.steps.map((x) => (x.id === n.id ? n : x)))} />
                  {linear && i > 0 && <label className="mt-3 flex items-center gap-2 text-[13px]"><input type="checkbox" checked={!s.dependsOn.length} onChange={(e) => setList(w.steps.map((x) => (x.id === s.id ? { ...x, dependsOn: e.target.checked ? [] : ['previous'] } : x)))} />Run even if an earlier step fails</label>}
                </Card>
              </li>
            ))}
          </ol>
          <Button className="mt-3 w-full" icon={<Plus size={15} />} disabled={w.steps.length >= MAX_STEPS} onClick={() => { const c = capability('postAssistantMessage')!; const last = w.steps[w.steps.length - 1]; setList([...w.steps, { id: `s${newId().slice(0, 8)}`, action: c.action, params: { ...c.defaults }, label: c.label, dependsOn: last ? [last.id] : [] }]) }}>Add action</Button>
        </>
      )}

      {errors.length > 0 && <ul role="alert" className="mt-4 rounded-2xl bg-bad/10 p-3 text-[13px] text-bad">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {saved && <p role="status" className="mt-4 text-[13px] text-good">{saved}</p>}

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" className="mr-auto" icon={<BookmarkPlus size={15} />} onClick={() => void keepAsTemplate()}>Save as template</Button>
        {templateId ? <Button variant="primary" disabled={busy} onClick={saveDraft}>Use template</Button>
          : w.enabled ? <Button variant="primary" disabled={busy} onClick={saveChanges}>Save changes</Button> : <>
            {!w.draft && <Button disabled={busy} onClick={saveChanges}>Save</Button>}
            {w.draft && <Button disabled={busy} onClick={saveDraft}>Save draft</Button>}
            <Button variant="primary" disabled={busy} onClick={openReview}>Review and activate</Button>
          </>}
      </div>

      <Modal open={review} onClose={() => setReview(false)} title={`Activate “${w.name}”?`}>
        <ul className="space-y-1 text-[13.5px]">{previewLines(w).map((l, i) => <li key={i} className={i ? undefined : 'font-semibold'}>{l}</li>)}</ul>
        <p className="mt-3 text-[12.5px] text-muted">It runs on this device while Hobbay is open. Actions that send or delete something ask again each time.</p>
        <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setReview(false)}>Not yet</Button><Button variant="primary" onClick={() => void activate()}>Activate</Button></div>
      </Modal>
    </div>
  )
}
