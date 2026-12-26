import { useEffect } from 'react'
import { Loader } from '@/components/Loader'
import { Pause, Play, Square } from 'lucide-react'
import { pauseLearning, stopLearning, useLearning } from '../store'
import { ConsentDialog } from './ConsentDialog'
import './learning.css'

/** Always on screen while Bobo is studying, on every page of Hobbay. Browsing has its own sign in the browser's toolbar. */
export function LearningSign() {
  const { session, now, progress, phase } = useLearning()
  useEffect(() => { document.documentElement.toggleAttribute('data-learning', !!session) }, [session])
  const paused = session?.status === 'paused', btn = 'grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 hover:bg-surface-3'
  return (
    <>
      <ConsentDialog />
      {session?.source === 'chess' && (
        <div data-control-ui data-testid="learning-sign" role="status" className="glass glass-strong fixed left-3 top-[max(10px,env(safe-area-inset-top))] z-[8900] flex max-w-[min(92vw,380px)] items-center gap-2.5 rounded-full py-1.5 pl-2 pr-1.5 text-[13px] shadow-lg">
          {phase === 'analysing' ? <span className="grid h-7 w-7 shrink-0 place-items-center"><Loader size={22} /></span> : <span className="lrn-orb !h-7 !w-7" data-phase={phase} aria-hidden />}
          <span className="min-w-0"><b className="block leading-tight">{paused ? 'Learning paused' : 'Learning'}</b><span className="block truncate text-[12px] text-muted">{paused ? 'Nothing is observed' : progress ? `${progress.what}, ${progress.done} of ${progress.total} done` : now ? now.title : 'Your chess games'}</span></span>
          <button className={btn} aria-label={paused ? 'Resume learning' : 'Pause learning'} onClick={() => void pauseLearning(!paused)}>{paused ? <Play size={15} /> : <Pause size={15} />}</button>
          <button className={btn} aria-label="Stop learning" onClick={() => void stopLearning()}><Square size={13} fill="currentColor" /></button>
        </div>
      )}
    </>
  )
}
