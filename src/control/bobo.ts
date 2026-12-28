/** Bobo ⇄ Bobo Control. The single hook dialogue.ts calls before its other flows. */
import { useApp } from '@/store/app'
import { getActiveGame } from '@/db/db'
import { levelById } from '@/engine/difficulty'
import { forbiddenRequest } from './allowlist'
import { isRunning, newPlan, runPlan, setPaused, stopNow } from './engine'
import { hasMarker, parseControl, stripMarker, type ControlIntent } from './intent'
import { planFromText } from './planner'
import { useControl } from './store'
import { browserFlow } from '@/browser/bobo/flow'
import { filmFlow } from '@/films/flow'
import { adaptiveFlow } from '@/adaptive/flow'
import './chess'

export interface ControlReply { text: string; ok: boolean; chips?: string[] }
const OFF = 'Bobo Control is turned off. Turn it on in Settings → Bobo Control and I can operate Hobbay for you on screen.'

export function startChess(side: 'w' | 'b', levelId: number | undefined, fresh: boolean, likeMe = false): ControlReply {
  const st = useControl.getState()
  if (!st.prefs.modules.includes('chess')) return { text: 'The Chess player module is switched off in Bobo Control settings.', ok: false }
  if (isRunning()) return { text: 'I am already working on something. Say “stop” first.', ok: false, chips: ['Stop'] }
  const lvl = levelById(levelId ?? st.prefs.chess.opponentLevel)
  const plan = newPlan(`Play chess as ${side === 'w' ? 'White' : 'Black'} against ${lvl.name}`, [
    { kind: 'navigate', params: { path: '/play', name: 'Chess' } },
    { kind: 'chess.play', params: { side, levelId: lvl.id, fresh, likeMe } },
  ])
  void runPlan(plan).then((r) => {
    const v = useControl.getState().chess
    if (v && v.status !== 'finished') useControl.getState().set({ chess: { ...v, status: r.plan.outcome === 'stopped' ? 'stopped' : 'error', error: r.ok ? undefined : r.plan.error } })
    useApp.getState().notify({ title: r.ok ? 'Chess game finished' : r.plan.outcome === 'stopped' ? 'Bobo stopped playing' : 'Bobo stopped playing chess', body: r.ok ? r.summary : r.plan.error ?? r.summary, kind: r.ok ? 'success' : 'warn' })
  })
  return {
    text: fresh
      ? `Starting a game ${likeMe ? 'in your style ' : ''}as ${side === 'w' ? 'White' : 'Black'} against ${lvl.name}. I'll set it up and play on the real board — say “pause” or “stop”, or press Stop, any time.`
      : `Continuing your chess game. I'll read the board and carry on — say “stop” any time.`,
    ok: true, chips: ['Pause', 'Stop', 'Explain your last move'],
  }
}

async function handle(i: ControlIntent): Promise<ControlReply> {
  const st = useControl.getState()
  switch (i.kind) {
    case 'stop': return stopNow() ? { text: 'Stopped. Anything already finished stays; nothing else will be changed.', ok: true } : { text: 'Nothing is running.', ok: true }
    case 'pause': if (!isRunning()) return { text: 'Nothing is running.', ok: true }; setPaused(true); return { text: 'Paused. Say “resume” to carry on.', ok: true, chips: ['Resume', 'Stop'] }
    case 'resume': if (!isRunning()) return { text: 'Nothing is paused.', ok: true }; setPaused(false); return { text: 'Carrying on.', ok: true }
    case 'explain': return { text: st.chess?.explanation ?? 'I have not played a move yet.', ok: true }
    case 'status': { const c = st.chess; return { text: c ? `${c.opponent}, ${c.sans.length} moves played, ${c.status}${c.result ? ` — ${c.result}` : ''}. Evaluation ${c.evalText} for me.` : 'I am not playing a game.', ok: true } }
    case 'chess-continue': {
      if (!(await getActiveGame())) return { text: 'There is no unfinished chess game. Ask me to play as White or Black.', ok: false }
      return startChess('w', undefined, false)
    }
    case 'chess-start': return startChess(i.side, i.levelId, true)
  }
}

/** Returns a reply when Bobo Control owns this message, otherwise null and Bobo carries on as usual. */
export async function controlFlow(text: string, now: Date): Promise<ControlReply | null> {
  if (!useControl.getState().loaded) await useControl.getState().load()
  // learning how the person does things, and playing chess the way they do
  const learn = await adaptiveFlow(text, (side) => (useControl.getState().prefs.enabled ? startChess(side, undefined, true, true) : { text: OFF, ok: false }))
  if (learn) return learn
  // websites, in Hobbay's own browser
  const film = await filmFlow(hasMarker(text) ? stripMarker(text) : text)
  if (film) return film
  const web = await browserFlow(hasMarker(text) ? stripMarker(text) : text)
  if (web) return web
  const { prefs } = useControl.getState()
  const running = isRunning()
  const intent = parseControl(text, { running, hasChess: !!useControl.getState().chess })
  if (intent) {
    if (!prefs.enabled && (intent.kind === 'chess-start' || intent.kind === 'chess-continue')) return /\b(chess|stockfish)\b/i.test(text) ? { text: OFF, ok: false } : null
    if (!prefs.enabled && !running) return null
    return handle(intent)
  }
  const marked = hasMarker(text)
  if (!marked && !(prefs.enabled && prefs.runAll)) return null
  if (!prefs.enabled) return { text: OFF, ok: false }
  const bad = forbiddenRequest(text)
  if (bad) { useControl.getState().say(`Refused: ${bad}`); return { text: bad, ok: false } }
  if (running) return { text: 'I am in the middle of something. Say “stop” to cancel it, or wait for it to finish.', ok: false, chips: ['Stop'] }
  const planned = planFromText(marked ? stripMarker(text) : text, now, !marked)
  if (!planned) return null
  if ('reply' in planned) return { text: planned.reply, ok: false }
  const r = await runPlan(planned.plan)
  return { text: r.summary, ok: r.ok }
}

/** Used by Action Commands: Bobo plays one side on the real board. */
export const playChessAs = startChess
