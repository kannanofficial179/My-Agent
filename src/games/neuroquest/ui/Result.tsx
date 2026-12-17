import { Award, Sparkles, Trophy } from 'lucide-react'
import { fmtTime } from '../../shared/finish'
import { MODE_INFO, type Session } from '../types'
import { NeuroQuestEngine } from '../engine'
import { bestKey, type Profile, type Recorded } from '../profile'
import { recommend, type Recommendation } from '../recommend'
import { Panel } from './kit'

export const modeName = (m: string) => (m === 'daily' ? 'Daily Brain Quest' : MODE_INFO[m as keyof typeof MODE_INFO].name)
const LEVEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert' }

export function ResultView({ session, rec, profile, onNext, onHome, onDash }: { session: Session; rec: Recorded; profile: Profile; onNext: (r: Recommendation) => void; onHome: () => void; onDash: () => void }) {
  const sum = NeuroQuestEngine.summary(session)
  const next = recommend(profile, rec.record)
  const pb = rec.previousBest
  const skill = session.mode === 'daily' ? 'a mix of memory, reasoning, focus, pattern-solving and dividing attention' : MODE_INFO[session.mode].skill
  const key = bestKey(session.mode, session.level, session.timed)
  const stat = (label: string, value: string) => <div className="rounded-2xl bg-white/60 px-3.5 py-2.5"><div className="text-[11.5px] text-muted">{label}</div><div className="text-[19px] font-semibold tabular-nums">{value}</div></div>
  return (
    <div className="mx-auto w-full max-w-[460px] space-y-3" data-testid="nq-result">
      <Panel className="text-center">
        <div className="text-[13px] text-muted">{modeName(session.mode)} · {LEVEL[session.level]} · {session.timed ? 'Timed' : 'Untimed'}</div>
        <div className="my-1 text-[52px] font-semibold leading-none tabular-nums" aria-label={`Score ${sum.score}`}>{sum.score}</div>
        <div className="text-[13px] text-muted">points</div>
        {rec.newBest && <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#f6c99c]/40 px-3 py-1 text-[13px] font-medium text-[#9a5a22]"><Trophy size={14} />New personal best</div>}
      </Panel>
      <div className="grid grid-cols-2 gap-2">
        {stat('Accuracy', `${Math.round(sum.accuracy * 100)}%`)}
        {stat('Completion time', fmtTime(session.activeMs || sum.timeMs))}
        {stat('Correct answers', String(sum.right))}
        {stat('Incorrect answers', String(sum.wrong))}
      </div>
      <Panel className="text-[14px] leading-relaxed">
        <div className="mb-1 font-semibold">Personal best</div>
        {pb ? <>Your best for this setting is <b className="tabular-nums">{pb.score}</b> ({Math.round(pb.accuracy * 100)}% accuracy). This run: <b className="tabular-nums">{sum.score}</b>, {sum.score > pb.score ? `${sum.score - pb.score} higher.` : sum.score === pb.score ? 'the same.' : `${pb.score - sum.score} lower.`}</> : <>This is your first result for this setting, so it is your starting point: <b className="tabular-nums">{profile.bests[key]?.score ?? sum.score}</b>.</>}
        {!rec.official && <div className="mt-1 text-muted">Today’s quest was already counted, so this run does not change your streak or records.</div>}
        <div className="mt-2 text-muted">Best streak this run: {session.bestStreak} · consistency {Math.round(sum.consistency * 100)}%{sum.bonus ? ` (+${sum.bonus} bonus)` : ''}</div>
      </Panel>
      <Panel className="text-[14px] leading-relaxed"><div className="mb-1 font-semibold">What this exercised</div>This game works {skill}. A game score shows how you did on these puzzles, not a clinical measurement.</Panel>
      {rec.unlocked.length > 0 && <Panel>{rec.unlocked.map((a) => <div key={a.id} className="flex items-center gap-2 text-[14px]"><Award size={16} className="text-[#c9a24b]" /><b>{a.name}</b><span className="text-muted">{a.how}</span></div>)}</Panel>}
      <Panel className="text-[14px]"><div className="mb-1 flex items-center gap-1.5 font-semibold"><Sparkles size={15} className="text-[#c9763a]" />Recommended next</div>
        <div className="mb-3 text-muted">{next.reason}</div>
        <button type="button" onClick={() => onNext(next)} className="inline-flex h-11 w-full items-center justify-center rounded-full bg-ink text-sm font-medium text-bg active:scale-[.98]">{modeName(next.mode)}{next.mode === 'daily' ? '' : ` · ${LEVEL[next.level]}`}</button></Panel>
      <div className="flex gap-2"><button type="button" onClick={onDash} className="h-10 flex-1 rounded-full bg-surface-2 text-sm">My progress</button><button type="button" onClick={onHome} className="h-10 flex-1 rounded-full bg-surface-2 text-sm">NeuroQuest home</button></div>
    </div>
  )
}
