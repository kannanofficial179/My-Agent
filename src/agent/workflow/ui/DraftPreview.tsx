/** What was understood from the request: trigger, actions in order, and what each still needs. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Info, Pencil, Trash2 } from 'lucide-react'
import type { Workflow } from '@/db/types'
import * as library from '@/music/library'
import { trackLanguage } from '@/music/mood'
import { Button, cx } from '@/components/ui'
import { llmEnabled } from '../../llm'
import { stepLabel } from '../capabilities'
import { requirements, type Facts, type Need } from '../requirements'
import { describeTrigger } from '../schedule'
import { TRIGGER_KIND, nodeKind } from './nodes'
import { inputClass } from './shared'

function useSongs(needed: boolean) {
  const [songs, setSongs] = useState<Facts['songs']>()
  useEffect(() => {
    if (!needed) return
    let on = true
    void library.listTracks().then((all) => {
      if (!on) return
      const byLanguage: Record<string, number> = {}
      for (const t of all) { const l = trackLanguage(t); if (l) byLanguage[l] = (byLanguage[l] ?? 0) + 1 }
      setSongs({ total: all.length, byLanguage })
    }).catch(() => {})
    return () => { on = false }
  }, [needed])
  return songs
}

const Line = ({ n }: { n: Need }) => (
  <li className={cx('flex gap-1.5 text-[12px]', n.level === 'blocker' ? 'text-bad' : n.level === 'warning' ? 'text-warn' : 'text-muted')}>
    {n.level === 'info' ? <Info size={13} className="mt-0.5 shrink-0" /> : <AlertTriangle size={13} className="mt-0.5 shrink-0" />}<span className="min-w-0">{n.text}</span>
  </li>
)

export function DraftPreview({ w, onChange, onDiscard }: { w: Workflow; onChange: (words: string) => Promise<string>; onDiscard: () => void }) {
  const songs = useSongs(w.steps.some((s) => s.action === 'generateMusicQueue' || s.action === 'playMusic'))
  const [words, setWords] = useState(''); const [note, setNote] = useState('')
  const needs = requirements(w, { aiReady: llmEnabled(), songs })
  const blockers = needs.filter((n) => n.level === 'blocker').length
  const after = (id: string) => w.steps.findIndex((s) => s.id === id) + 1
  return (
    <section aria-label="Draft preview" data-testid="draft-preview" className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h3 className="text-[15px] font-semibold">{w.name}</h3><p className="text-[12px] text-muted">Saved as a draft. It does not run until you activate it.</p></div>
        <span className={cx('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium', blockers ? 'bg-bad/10 text-bad' : 'bg-good/10 text-good')}>
          {blockers ? <AlertTriangle size={13} /> : <CheckCircle2 size={13} />}{blockers ? `${blockers} thing${blockers === 1 ? '' : 's'} to set up` : 'Ready to review'}
        </span>
      </div>
      <ol className="mt-3 space-y-2">
        <li className="t-task flex gap-2.5 rounded-2xl border border-line p-3">
          <span className="tint grid h-8 w-8 shrink-0 place-items-center rounded-lg"><TRIGGER_KIND.Icon size={15} /></span>
          <div className="min-w-0"><div className="text-[11px] uppercase tracking-wide text-muted">Trigger</div><div className="text-[13.5px] font-medium">{describeTrigger(w.trigger)}</div></div>
        </li>
        {w.steps.map((s, i) => {
          const k = nodeKind(s.action); const mine = needs.filter((n) => n.stepId === s.id)
          return (
            <li key={s.id} data-testid="preview-step" className={cx(k.tint, 'flex gap-2.5 rounded-2xl border p-3', mine.some((n) => n.level === 'blocker') ? 'border-bad/40' : 'border-line')}>
              <span className="tint grid h-8 w-8 shrink-0 place-items-center rounded-lg"><k.Icon size={15} /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] uppercase tracking-wide text-muted">Step {i + 1} · {s.dependsOn.length ? `after step ${s.dependsOn.map(after).join(' and ')}` : 'after the trigger'}</div>
                <div className="break-words text-[13.5px] font-medium">{stepLabel(s)}</div>
                {mine.length > 0 && <ul className="mt-1 space-y-0.5">{mine.map((n) => <Line key={n.text} n={n} />)}</ul>}
              </div>
            </li>
          )
        })}
      </ol>
      <ul className="mt-2.5 space-y-0.5">{needs.filter((n) => !n.stepId).map((n) => <Line key={n.text} n={n} />)}</ul>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const said = words.trim(); if (!said) return; void onChange(said).then((reply) => { setNote(reply); setWords('') }) }}>
        <input aria-label="Change this draft" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Change the time to 7 AM" className={inputClass} />
        <Button type="submit">Apply</Button>
      </form>
      {note && <p role="status" className="mt-1.5 text-[12.5px] text-muted">{note}</p>}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" type="button" onClick={onDiscard} icon={<Trash2 size={13} />}>Discard</Button>
        <Link to={`/workflows/${w.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[13px] font-medium text-bg hover:opacity-90"><Pencil size={13} />Open in editor</Link>
      </div>
    </section>
  )
}
