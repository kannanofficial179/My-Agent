import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Copy, Pause, Pencil, Play, Trash2, Zap } from 'lucide-react'
import type { Workflow, WorkflowRun } from '@/db/types'
import { Badge, Button, Card, Empty, PageHeader, Segmented, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { matchesFilter } from '@/agent/workflow/model'
import { engine } from '@/agent/workflow/engine'
import { describeTrigger } from '@/agent/workflow/schedule'
import { missingFields } from '@/agent/workflow/capabilities'
import { Composer } from '@/agent/workflow/ui/Composer'
import { Gallery } from '@/agent/workflow/ui/Gallery'
import { RunRow, needsMe, useEngine, when } from '@/agent/workflow/ui/shared'

type Filter = 'all' | 'active' | 'paused' | 'scheduled' | 'drafts' | 'failed'
type Tab = 'mine' | 'templates' | 'history'
const FILTERS: { value: Filter; label: string }[] = [{ value: 'all', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }, { value: 'scheduled', label: 'Scheduled' }, { value: 'drafts', label: 'Drafts' }, { value: 'failed', label: 'Failed' }]

function Overview({ workflows, runs }: { workflows: Workflow[]; runs: WorkflowRun[] }) {
  const figures: [string, number, string?][] = [
    ['Workflows', workflows.length], ['Active', workflows.filter((w) => w.enabled).length], ['Scheduled', workflows.filter((w) => w.enabled && w.nextRunAt).length],
    ['Awaiting approval', runs.filter(needsMe).length, 'text-warn'], ['Failed runs', runs.filter((r) => r.status === 'failed').length, 'text-bad'], ['Successful runs', runs.filter((r) => r.status === 'completed').length, 'text-good'],
  ]
  const next = workflows.filter((w) => w.enabled && w.nextRunAt).sort((a, b) => a.nextRunAt! - b.nextRunAt!)[0]
  const listening = workflows.filter((w) => w.enabled && w.trigger.type === 'event').length
  return (
    <Card className="mb-6 p-0">
      <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-[inherit] bg-line lg:grid-cols-6">
        {figures.map(([label, n, tone]) => <div key={label} className="bg-bg px-3 py-3"><dt className="text-[11.5px] leading-tight text-muted">{label}</dt><dd className={cx('mt-1 text-[22px] font-semibold tabular-nums', n > 0 && tone)}>{n}</dd></div>)}
      </dl>
      <p className="px-4 py-3 text-[12.5px] text-muted">
        {next ? <>Next: <span className="text-ink">{next.name}</span>, {when(next.nextRunAt!)}. </> : 'Nothing is scheduled. '}
        {listening > 0 && `${listening} waiting for something to happen. `}
        Automations run on this device while Hobbay is open. A time missed by under 6 hours runs when you next open it; older ones are skipped.
      </p>
    </Card>
  )
}

function Row({ w }: { w: Workflow }) {
  const nav = useNavigate()
  const [confirm, setConfirm] = useState(false); const [busy, setBusy] = useState(false); const [note, setNote] = useState('')
  const toggle = async (on: boolean) => {
    setNote('')
    if (on) {
      if (w.draft) { nav(`/workflows/${w.id}`); return }                     // a draft is reviewed before its first start
      const missing = w.steps.flatMap(missingFields); if (missing.length) { setNote(missing.join(' ')); return }
    }
    if (!(await engine.setEnabled(w.id, on))) setNote('It could not be switched on. Open it to see what is missing.')
  }
  return (
    <div className="border-b border-line px-4 py-3.5 last:border-0" data-testid="workflow-card">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2"><span aria-hidden className={cx('h-2 w-2 shrink-0 rounded-full', w.lastStatus === 'failed' ? 'bg-bad' : w.lastStatus === 'completed' ? 'bg-good' : 'bg-surface-3')} /><span className="line-clamp-2 min-w-0 break-words text-[15px] font-semibold">{w.name}</span>{w.draft && <Badge tone="warn">draft</Badge>}</div>
          {w.description && <div className="line-clamp-2 break-words text-[12.5px] text-muted">{w.description}</div>}
          <div className="mt-0.5 text-[12px] text-muted">{describeTrigger(w.trigger)} · {w.steps.length} action{w.steps.length === 1 ? '' : 's'}{w.lastRunAt ? ` · last ${when(w.lastRunAt)} (${w.lastStatus ?? 'ran'})` : ' · never run'}{w.enabled && w.nextRunAt ? ` · next ${when(w.nextRunAt)}` : ''}</div>
          {(w.pausedReason || note) && <div className="mt-0.5 text-[12px] text-bad">{note || w.pausedReason}</div>}
        </div>
        <label className="flex shrink-0 cursor-pointer items-center"><input type="checkbox" role="switch" aria-label={`${w.enabled ? 'Disable' : 'Enable'} ${w.name}`} checked={w.enabled} onChange={(e) => void toggle(e.target.checked)} className="peer sr-only" /><span className="set-switch" /></label>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        <Button size="sm" variant="soft" disabled={busy || !w.steps.length} onClick={async () => { const m = w.steps.flatMap(missingFields); if (m.length) { setNote(m.join(' ')); return }; setBusy(true); await engine.runNow(w.id); setBusy(false) }} icon={<Zap size={14} />}>Run now</Button>
        <Button size="sm" variant="ghost" onClick={() => nav(`/workflows/${w.id}`)} icon={<Pencil size={14} />}>Edit</Button>
        <Button size="sm" variant="ghost" onClick={() => void engine.duplicate(w.id)} icon={<Copy size={14} />}>Duplicate</Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} icon={<Trash2 size={14} />}>Delete</Button>
      </div>
      {confirm && <div className="mt-2.5 rounded-2xl bg-bad/10 p-3 text-sm"><p className="mb-2">Delete “{w.name}” and its history?</p><div className="flex justify-end gap-2"><Button size="sm" onClick={() => setConfirm(false)}>Keep</Button><Button size="sm" variant="danger" onClick={() => void engine.remove(w.id)}>Delete</Button></div></div>}
    </div>
  )
}

export default function Workflows() {
  const { workflows, runs, loaded } = useEngine()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('t') as Tab | null) ?? 'mine'
  const [filter, setFilter] = useState<Filter>('all')
  const paused = useApp((s) => s.settings.automationsPaused)
  const patch = useApp((s) => s.patchSettings)
  const shown = workflows.filter((w) => matchesFilter(w, filter))
  const waiting = runs.filter(needsMe)

  const setPaused = async (v: boolean) => { await patch({ automationsPaused: v }); if (!v) await engine.tick() }

  return (
    <div className={cx('mx-auto', tab === 'templates' ? 'max-w-6xl' : 'max-w-3xl')}>
      <PageHeader title="Automations" actions={workflows.length > 0 && <Button size="sm" variant={paused ? 'primary' : 'soft'} onClick={() => void setPaused(!paused)} icon={paused ? <Play size={14} /> : <Pause size={14} />}>{paused ? 'Resume all' : 'Pause all'}</Button>} />
      {paused && <p role="status" className="mb-4 rounded-2xl bg-warn/12 px-4 py-3 text-[13px]">All automations are paused. Nothing runs by itself; “Run now” still works.</p>}
      <div className="mb-5"><Segmented label="Section" value={tab} onChange={(v) => setParams(v === 'mine' ? {} : { t: v }, { replace: true })} options={[{ value: 'mine', label: 'My automations' }, { value: 'templates', label: 'Templates' }, { value: 'history', label: 'History' }]} /></div>

      {!loaded ? null : tab === 'templates' ? (
        <Gallery />
      ) : tab === 'history' ? (
        runs.length ? <Card className="p-0">{runs.slice(0, 50).map((r) => <RunRow key={r.id} r={r} />)}</Card>
          : <Empty title="No executions yet">Every run is listed here with what each step did.</Empty>
      ) : (
        <>
          <Composer />
          {workflows.length > 0 && <Overview workflows={workflows} runs={runs} />}
          {waiting.length > 0 && <section className="mb-6"><h2 className="mb-2 text-[15px] font-semibold">Waiting for you</h2><Card className="p-0">{waiting.map((r) => <RunRow key={r.id} r={r} />)}</Card></section>}
          {workflows.length === 0 ? (
            <Empty icon={<Zap size={28} />} title="No automations yet">Describe one above, start from a template, or tell the assistant “Every morning at 8 show my tasks”.</Empty>
          ) : (
            <section className="mb-6">
              <div className="mb-2 overflow-x-auto"><Segmented label="Filter" value={filter} onChange={setFilter} options={FILTERS} /></div>
              {shown.length ? <Card className="p-0">{shown.map((w) => <Row key={w.id} w={w} />)}</Card> : <p className="px-1 text-[13px] text-muted">Nothing under this filter.</p>}
            </section>
          )}
          {runs.length > 0 && <section><h2 className="mb-2 text-[15px] font-semibold">Recent activity</h2><Card className="p-0">{runs.filter((r) => !needsMe(r)).slice(0, 5).map((r) => <RunRow key={r.id} r={r} />)}</Card></section>}
        </>
      )}
    </div>
  )
}
