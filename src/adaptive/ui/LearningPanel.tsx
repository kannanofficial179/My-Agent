import { useEffect, useMemo, useState } from 'react'
import { Loader } from '@/components/Loader'
import { Check, Download, Globe, Pencil, Sparkles, Swords, X } from 'lucide-react'
import { Button, Segmented } from '@/components/ui'
import { ConfirmModal } from '@/games/shared/ui'
import { Row, Section, fieldClass } from '@/settings/kit'
import { loadBrowser, useBrowser } from '@/browser/store'
import { adapterById, adapters } from '../adapters'
import { improvements, type Growth } from '../chessStyle'
import { allowSite, askToLearn, decideMethod, exportLearning, forget, judge, loadLearning, patchLearning, pauseLearning, stopLearning, useLearning } from '../store'
import type { Mode, Preference } from '../types'
import './learning.css'

const PHASE = { idle: 'Not learning', observing: 'Observing', analysing: 'Analysing', learning: 'Learning', paused: 'Paused', stopped: 'Stopped for safety' } as const
const MODE: Record<Mode, string> = { observe: 'Bobo learns, and changes nothing.', assist: 'Bobo also uses confirmed and well-supported preferences in summaries and suggestions.', automate: 'Bobo can also run methods you approved, when you ask. Every usual approval still applies.' }
const GROW: Record<Growth, string> = { preserve: 'Stays closest to how you play, even when it costs a little.', improve: 'Prefers the stronger move unless yours is nearly as good.', gradual: 'Starts close to your style and gets stricter over about ten games.' }

function Trait({ p }: { p: Preference }) {
  const [edit, setEdit] = useState<string | null>(null), sure = Math.round(p.confidence * 100), told = p.origin !== 'inferred'
  const icon = 'grid h-9 w-9 place-items-center rounded-full bg-surface-2 hover:bg-surface-3'
  return (
    <li className="py-3.5" data-origin={p.origin}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1"><p className="text-[14px]"><span className="text-muted">{p.label}: </span><b>{p.value}</b></p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{p.evidence} {adapterById(p.adapter)?.name}, last seen {new Date(p.lastAt).toLocaleDateString()}.</p></div>
        <span className="flex gap-1.5">
          {p.origin !== 'confirmed' && <button className={icon} aria-label={`Confirm ${p.label}`} title="That’s right" onClick={() => void judge(p.id, 'confirm')}><Check size={15} /></button>}
          <button className={icon} aria-label={`Correct ${p.label}`} title="Correct it" onClick={() => setEdit(edit === null ? p.value : null)}><Pencil size={14} /></button>
          {p.origin !== 'rejected' && <button className={icon} aria-label={`Reject ${p.label}`} title="Not true" onClick={() => void judge(p.id, 'reject')}><X size={15} /></button>}
        </span>
      </div>
      {edit !== null && <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void judge(p.id, { value: edit }); setEdit(null) }}><input autoFocus aria-label={`New value for ${p.label}`} className={fieldClass} value={edit} onChange={(e) => setEdit(e.target.value)} /><Button type="submit" variant="primary">Save</Button></form>}
      <div className="mt-2 flex items-center gap-2.5 text-[12px] text-muted">{told ? <span>{p.origin === 'rejected' ? 'You said this is not true. It is never used.' : p.origin === 'corrected' ? 'You corrected this' : 'You confirmed this'}</span> : <><span role="meter" aria-label={`Confidence in ${p.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={sure} className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-accent" style={{ width: `${sure}%` }} /></span><span>{sure}% sure, {p.count} observation{p.count === 1 ? '' : 's'}{p.term === 'temporary' ? ', may be passing' : ''}</span></>}</div>
    </li>
  )
}

export function LearningPanel() {
  const s = useLearning(), browsing = useBrowser((b) => b.prefs.learn), [ask, setAsk] = useState<{ title: string; body: string; run: () => void } | null>(null)
  useEffect(() => { void loadLearning(); void loadBrowser() }, [])
  const tips = useMemo(() => improvements(s.reviews), [s.reviews]), live = s.session, seen = s.preferences.filter((p) => p.origin !== 'rejected'), no = s.preferences.filter((p) => p.origin === 'rejected'), suggested = s.methods.filter((m) => m.status === 'suggested'), approved = s.methods.filter((m) => m.status === 'approved')
  const save = () => { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([exportLearning()], { type: 'application/json' })); a.href = u; a.download = `hobbay-learning-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000) }
  return (
    <div className="space-y-6" data-testid="learning-panel">
      <Section title="Learning from what you do" icon={Sparkles} description="Bobo learns how you browse, read, watch and play, only while you let it, and shows its evidence.">
        <div className="flex flex-wrap items-center gap-4 py-4">
          {s.phase === 'analysing' ? <span className="grid h-14 w-14 shrink-0 place-items-center"><Loader size={40} /></span> : <span className="lrn-orb" data-phase={s.phase} aria-hidden />}
          <div className="min-w-0 flex-1" role="status"><p className="font-medium" data-testid="learning-phase">{PHASE[s.phase]}</p><p className="text-[13px] leading-snug text-muted">{s.progress ? `${s.progress.what}: ${s.progress.done} of ${s.progress.total} done` : s.now ? `${s.now.title} (${adapterById(s.now.adapter)?.name})` : live ? `${live.observed} observation${live.observed === 1 ? '' : 's'} so far` : browsing ? 'Starts when you open the browser.' : 'Nothing is observed until you switch it on.'}</p></div>
          {live && <span className="flex gap-2"><Button size="sm" variant="soft" onClick={() => void pauseLearning(live.status !== 'paused')}>{live.status === 'paused' ? 'Resume' : 'Pause'}</Button><Button size="sm" variant="danger" onClick={() => void stopLearning()}>Stop</Button></span>}
        </div>
        {s.problem && <p role="alert" className="py-3 text-[13px]">{s.problem}</p>}
        {!live && <div className="flex flex-wrap gap-2 py-4"><Button variant="primary" icon={<Swords size={16} />} onClick={() => askToLearn('chess')}>Learn my chess</Button>{browsing ? <Button variant="soft" icon={<Globe size={16} />} onClick={() => void stopLearning()}>Stop learning my browsing</Button> : <Button variant="soft" icon={<Globe size={16} />} onClick={() => askToLearn('browser')}>Learn my browsing</Button>}</div>}
        <Row label="What Bobo may do" desc={MODE[s.settings.mode]}><Segmented label="Mode" value={s.settings.mode} onChange={(mode) => void patchLearning({ mode })} options={[{ value: 'observe', label: 'Observe' }, { value: 'assist', label: 'Assist' }, { value: 'automate', label: 'Automate' }]} /></Row>
      </Section>

      <Section title="What Bobo has learned" description="Only you can make something permanent. Unconfirmed ideas fade after about a month without new evidence.">
        {seen.length ? <ul className="divide-y divide-line">{seen.map((p) => <Trait key={p.id} p={p} />)}</ul> : <p className="py-4 text-[13px] text-muted">Nothing yet. A preference appears after at least three related observations, or one studied chess game.</p>}
        {no.length > 0 && <details className="py-3 text-[13px]"><summary className="cursor-pointer text-muted">Rejected ({no.length})</summary><ul className="divide-y divide-line">{no.map((p) => <Trait key={p.id} p={p} />)}</ul></details>}
      </Section>

      <Section title="Playing like you" icon={Swords} description="Hobbay’s own chess board is the game Bobo can both study and play. Say “play like me”." footer="Free Fire, BGMI and other online games: Bobo cannot see or play them. Their rules forbid automated play, and Hobbay can’t see other apps. You can describe a round in chat and go through it together.">
        <Row label="How to use your style" desc={GROW[s.settings.growth]}><Segmented label="Style" value={s.settings.growth} onChange={(growth) => void patchLearning({ growth })} options={[{ value: 'preserve', label: 'Preserve' }, { value: 'improve', label: 'Improve' }, { value: 'gradual', label: 'Gradual' }]} /></Row>
        {s.reviews.length > 0 && <Row label="Games studied" desc={`${s.reviews.filter((r) => r.result === 'win').length} won, ${s.reviews.filter((r) => r.result === 'draw').length} drawn, ${s.reviews.filter((r) => r.result === 'loss').length} lost`}><b>{s.reviews.length}</b></Row>}
        {tips.map((t) => <div key={t.text} className="py-3 text-[14px]"><p className="font-medium">{t.text}</p><p className="mt-0.5 text-[12.5px] text-muted">{t.evidence} {Math.round(t.confidence * 100)}% sure.</p></div>)}
        {!tips.length && <p className="py-4 text-[13px] text-muted">{s.reviews.length < 2 ? 'Improvement ideas need at least two studied games.' : 'No mistake pattern has repeated often enough to report.'}</p>}
      </Section>

      {(suggested.length > 0 || approved.length > 0) && <Section title="Your usual methods" description="Paths you took at least three times. A saved method only opens these pages in order and reads the last one.">
        {[...suggested, ...approved].map((m) => (
          <div key={m.id} className="py-4 text-[13px]"><p className="text-[14px] font-medium">{m.site}, seen {m.seen} times</p><ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-muted">{m.steps.map((x, i) => <li key={i} className="break-words">{x.title || x.url}</li>)}</ol>
            <p className="mt-2 text-muted">Needs: Automate mode. Result: the last page, read to you. Risk: the pages may have changed since. It presses nothing.</p>
            <div className="mt-2 flex gap-2">{m.status === 'suggested' && <Button size="sm" variant="primary" onClick={() => void decideMethod(m.id, 'approved')}>Save method</Button>}<Button size="sm" variant="ghost" onClick={() => void decideMethod(m.id, 'dismissed')}>{m.status === 'approved' ? 'Remove' : 'Dismiss'}</Button></div></div>))}
      </Section>}

      <Section title="Sites left out" description="Mail, messages, banking and sign-in pages are always left out. Say “don’t learn from this site” to add one.">
        {s.settings.blocked.length ? s.settings.blocked.map((x) => <Row key={x} label={x}><Button size="sm" variant="ghost" onClick={() => void allowSite(x)}>Allow again</Button></Row>) : <p className="py-4 text-[13px] text-muted">No other sites are left out.</p>}
        <details className="py-3 text-[13px]"><summary className="cursor-pointer font-medium">What each kind of activity shows Bobo</summary><ul className="mt-2 space-y-1.5 text-muted">{adapters().map((a) => <li key={a.id}><b className="text-ink">{a.name}.</b> {a.sees}</li>)}</ul></details>
      </Section>

      <Section title="Learning history and privacy" footer="Kept on this device, separately for each account, and in backup files you export. The learning record is not copied to the cloud. Preferences you confirm also join Bobo’s memory, which cloud sync includes if you use it.">
        {s.sessions.slice(0, 8).map((x) => <Row key={x.id} label={`${x.source === 'chess' ? 'Chess' : 'Browser'}, ${new Date(x.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`} desc={`${x.observed} observation${x.observed === 1 ? '' : 's'}${x.why ? `. ${x.why}.` : ''}`}><Button size="sm" variant="ghost" onClick={() => setAsk({ title: 'Delete this session?', body: 'What was learned from it is removed and your profile is worked out again without it.', run: () => void forget({ session: x.id }) })}>Delete</Button></Row>)}
        <Row label="Your data" desc={`${s.observations.length} page observations, ${s.reviews.length} games, ${s.preferences.length} preferences`}><span className="flex flex-wrap gap-2"><Button size="sm" variant="soft" icon={<Download size={14} />} onClick={save}>Export</Button><Button size="sm" variant="danger" onClick={() => setAsk({ title: 'Delete your learning profile?', body: 'Every session, preference, saved method and left-out site is removed, including preferences you confirmed. This cannot be undone.', run: () => void forget('all') })}>Delete all</Button></span></Row>
      </Section>
      <ConfirmModal open={!!ask} title={ask?.title ?? ''} body={ask?.body ?? ''} confirm="Delete" danger onClose={() => setAsk(null)} onConfirm={() => ask?.run()} />
    </div>
  )
}
