import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BoboOrb, type OrbState } from '@/agent/ui/BoboOrb'
import { ChevronDown, ChevronUp, Pause, Play, Square, X, Check, AlertTriangle } from 'lucide-react'
import { useFx } from '@/transform/Energy'
import { useAnimation } from '@/transform/manager'
import { planPct } from '../progress'
import { useChat } from '@/agent/ui/chatStore'
import { answerConfirm, setPaused, stopNow } from '../engine'
import { useControl } from '../store'
import { ChessDashboard } from './ChessDashboard'
import { Checklist } from './Checklist'
import './control.css'

/** The frame, the shield and the always-reachable Stop. Everything here reflects real executor state. */
export function ControlOverlay() {
  const { session, border, activity, plan, confirm, chess, notice, prefs, loaded } = useControl()
  const running = session === 'running' || session === 'paused'
  const anim = useAnimation(), fxOrb = useFx()
  // the orb stays for the finishing pulse, then gives way to the result icon
  const orbOn = running || (fxOrb && anim.source === 'control' && (anim.phase === 'completed' || anim.phase === 'error'))
  // while paused the person has the app back; the shield returns when Bobo resumes
  const shield = running && prefs.blockInput && session !== 'paused'
  const [more, setMore] = useState(false)
  const [folded, setFolded] = useState(false)   // dragged down into a small round button
  const [dragY, setDragY] = useState(0)
  // the round button can be dropped anywhere on screen, and stays where it was left
  const [bubble, setBubble] = useState<{ x: number; y: number } | null>(() => { try { const v = JSON.parse(localStorage.getItem('gm-control-bubble') ?? 'null'); return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null } catch { return null } })
  const bubbleRef = useRef(bubble); bubbleRef.current = bubble
  const bdrag = useRef<{ dx: number; dy: number; x0: number; y0: number; moved: boolean } | null>(null)
  const drag = useRef<{ y0: number; moved: boolean } | null>(null)
  useEffect(() => { if (confirm) setFolded(false) }, [confirm])   // a question for you always comes up
  useEffect(() => { if (!running && !notice) setFolded(false) }, [running, notice])
  // the same animation Bobo shows in chat while it thinks, moving to match what is really happening
  const orb: OrbState = border === 'verifying' ? 'verifying' : border === 'navigating' ? 'searching' : border === 'typing' || border === 'saving' ? 'executing' : 'analysing'
  // the person's chosen colour for the frame, pointer and highlight
  useEffect(() => {
    const c = prefs.color, r = document.documentElement.style; if (!loaded) return
    if (c) { r.setProperty('--ctl-user-c', c); r.setProperty('--ctl-user-c2', 'color-mix(in srgb, ' + c + ' 60%, #7c5cff)') } else { r.removeProperty('--ctl-user-c'); r.removeProperty('--ctl-user-c2') }
    if (loaded) try { if (c) localStorage.setItem('gm-energy', c); else localStorage.removeItem('gm-energy') } catch { /* storage unavailable */ }   // so the next visit starts in it (store/app.ts)
  }, [prefs.color, loaded])

  // the chat panel would cover the page being operated: tuck it away during a run and bring it back after, with Bobo's answer in it
  const chatWas = useRef<string | null>(null)
  useEffect(() => {
    if (running && chatWas.current === null) { const v = useChat.getState().view; chatWas.current = v; if (v !== 'closed') useChat.getState().setView('closed') }
    if (!running && chatWas.current !== null) { const v = chatWas.current; chatWas.current = null; if (v !== 'closed') useChat.getState().setView(v as never) }
  }, [running])
  useEffect(() => {
    if (!running) return
    // while Bobo is driving, stray keystrokes must not land in the app; Escape is always the emergency stop
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopNow(); return }
      if (shield && !(e.target as Element | null)?.closest?.('[data-control-ui]')) { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('keydown', key, true); window.addEventListener('keypress', key, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('keypress', key, true) }
  }, [running, shield])
  const web = !!plan?.steps.some((x) => x.kind === 'browser.task')
  useEffect(() => { if (!notice) return; const t = setTimeout(() => useControl.getState().set({ notice: null }), notice.kind === 'ok' ? (web && !more ? 6000 : 20000) : 30000); return () => clearTimeout(t) }, [notice, web, more])          // in the browser it lies over the toolbar, so it goes sooner

  const isWeb = web
  const isChess = !!plan?.steps.some((x) => x.kind === 'chess.play')
  const showPanel = running || !!notice || !!confirm || (isChess && !!chess && chess.status !== 'starting' && !running)
  if (!running && border === 'idle' && !showPanel) return null
  const done = plan ? plan.steps.filter((s) => s.status === 'done').length : 0
  const total = plan?.steps.length ?? 0, percent = plan && running ? planPct(plan) : null

  return createPortal(
    <>
      {border !== 'idle' && <div className="ctl-border" data-state={border} data-testid="control-border" aria-hidden />}
      {shield && <div className="fixed inset-0 z-[8995] cursor-progress" data-testid="control-shield" onPointerDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()} onWheel={(e) => e.preventDefault()} aria-hidden />}
      {showPanel && folded && (
        <div data-control-ui data-testid="control-bubble" className="fixed z-[9100] touch-none" style={bubble ? { left: bubble.x, top: bubble.y } : { right: 12, top: 'max(12px, env(safe-area-inset-top))' }}>
          <button aria-label="Show Bobo panel" title="Tap to open · drag to move" data-testid="control-bubble-button"
            onPointerDown={(e) => { const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect(); bdrag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId) }}
            onPointerMove={(e) => { const d = bdrag.current; if (!d) return; if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return; d.moved = true; setBubble({ x: Math.max(4, Math.min(window.innerWidth - 60, e.clientX - d.dx)), y: Math.max(4, Math.min(window.innerHeight - 60, e.clientY - d.dy)) }) }}
            onPointerUp={() => { const d = bdrag.current; bdrag.current = null; if (!d?.moved) setFolded(false); else try { localStorage.setItem('gm-control-bubble', JSON.stringify(bubbleRef.current)) } catch { /* ignore */ } }}
            className="glass glass-strong grid h-14 w-14 cursor-grab place-items-center rounded-full shadow-lg active:cursor-grabbing">
            {orbOn ? <BoboOrb state={orb} size={36} paused={session === 'paused'} /> : notice?.kind === 'error' ? <AlertTriangle size={22} className="text-red-500" /> : <Check size={22} className="text-emerald-500" />}
          </button>
        </div>
      )}
      {showPanel && !folded && (
        <div data-control-ui data-testid="control-panel" role="region" aria-label="Bobo Control" className="pointer-events-none fixed inset-x-0 top-[max(10px,env(safe-area-inset-top))] z-[9100] flex flex-col items-center gap-2 px-3">
          <div style={{ transform: dragY ? `translateY(${dragY}px)` : undefined, transition: drag.current ? 'none' : 'transform .2s' }} title="Drag down to fold into a round button" data-testid="control-handle"
            onPointerDown={(e) => { if ((e.target as Element).closest('button')) return; drag.current = { y0: e.clientY, moved: false }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }}
            onPointerMove={(e) => { const d = drag.current; if (!d) return; const dy = e.clientY - d.y0; if (Math.abs(dy) > 4) d.moved = true; setDragY(Math.max(0, Math.min(dy, 160))) }}
            onPointerUp={() => { const d = drag.current; drag.current = null; if (d?.moved && dragY > 40) setFolded(true); setDragY(0) }}
            onPointerCancel={() => { drag.current = null; setDragY(0) }}
            className="glass glass-strong pointer-events-auto flex w-full max-w-[560px] cursor-grab touch-none items-center gap-3 rounded-2xl p-2.5 pl-3.5 text-[13px] shadow-lg active:cursor-grabbing" role="status" aria-live="polite">
            <span className="grid h-7 w-7 shrink-0 place-items-center" aria-hidden>{orbOn ? <BoboOrb state={orb} size={28} paused={session === 'paused'} /> : notice?.kind === 'error' ? <AlertTriangle size={18} className="text-red-500" /> : <Check size={18} className="text-emerald-500" />}</span>
            <div className="min-w-0 flex-1">
              <div className="font-medium leading-tight">{running ? (isChess ? 'Bobo is playing chess' : isWeb ? 'Bobo is browsing' : 'Bobo is working') : notice?.kind === 'error' ? 'Bobo stopped' : 'Bobo finished'}</div>
              <div className="line-clamp-2 leading-snug text-muted" data-testid="control-activity">{running ? `${session === 'paused' ? 'Paused · ' : ''}${activity}${total > 1 ? ` · step ${Math.min(done + 1, total)} of ${total}` : ''}` : notice?.text ?? ''}</div>
            </div>
            {!!plan && <button onClick={() => setMore(!more)} aria-expanded={more} aria-label={more ? (isChess ? 'Hide chess details' : 'Hide checklist') : (isChess ? 'Show chess details' : 'Show checklist')} className="flex h-9 items-center gap-1 rounded-full bg-surface-2 px-3 font-medium hover:bg-surface-3"><span className={running ? 'max-sm:hidden' : ''}>Actions</span>{percent !== null && <span className="tabular-nums" aria-hidden>{percent}%</span>}{more ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>}
            {running && <>
              <button onClick={() => setPaused(session !== 'paused')} aria-label={session === 'paused' ? 'Resume Bobo' : 'Pause Bobo'} className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 hover:bg-surface-3">{session === 'paused' ? <Play size={15} /> : <Pause size={15} />}</button>
              <button onClick={() => stopNow()} aria-label="Stop Bobo" data-testid="control-stop" className="flex h-9 items-center gap-1.5 rounded-full bg-red-600 px-3.5 font-semibold text-white hover:bg-red-500"><Square size={13} fill="currentColor" />Stop</button>
            </>}
            {!running && notice && <button onClick={() => useControl.getState().set({ notice: null })} aria-label="Dismiss" className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-2"><X size={14} /></button>}
          </div>
          {confirm && (
            <div className="glass glass-strong pointer-events-auto w-full max-w-[560px] rounded-2xl p-3.5 text-[13px] shadow-lg" role="alertdialog" aria-label="Confirm" data-testid="control-confirm">
              <p className="mb-3 max-h-[42dvh] overflow-auto whitespace-pre-line font-medium [overflow-wrap:anywhere]">{confirm.text}</p>
              <div className="flex justify-end gap-2"><button onClick={() => answerConfirm(false)} className="h-9 rounded-full bg-surface-2 px-4 font-medium hover:bg-surface-3">Cancel</button><button onClick={() => answerConfirm(true)} className="h-9 rounded-full bg-red-600 px-4 font-semibold text-white hover:bg-red-500" data-testid="control-confirm-yes">Yes, go ahead</button></div>
            </div>
          )}
          {more && plan && (isChess && chess ? <ChessDashboard running={running} /> : <Checklist />)}
        </div>
      )}
    </>,
    document.body,
  )
}
