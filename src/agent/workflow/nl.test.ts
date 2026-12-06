import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { bus } from '../bus'
import { dropContextCache } from '../context'
import { handleMessage, setPreprocessor } from '../dialogue'
import { registerChess, type ChessBridge } from '../bridges'
import { setNavigator } from '../nav'
import { engine } from './engine'
import { parseWorkflow } from './nl'
import { workflowPreprocess } from './chat'
import { Chess } from 'chess.js'

const NOW = new Date(2026, 11, 6, 9, 0, 0)

describe('workflow language → draft', () => {
  it('"Every morning at 8 show my tasks" → daily 08:00', () => {
    const r = parseWorkflow('Every morning at 8 show my tasks, reminders and schedule', NOW)
    expect(r.status).toBe('ready'); if (r.status !== 'ready') return
    expect(r.draft.trigger).toEqual({ type: 'schedule', time: '08:00', days: [] }); expect(r.draft.steps[0].action).toBe('showDailySummary'); expect(r.draft.immediate).toBe(false)
  })
  it('"Every evening at 9 summarise completed tasks" → 21:00', () => {
    const r = parseWorkflow('Every evening at 9 summarize my completed tasks', NOW); expect(r.status === 'ready' && r.draft.trigger).toEqual({ type: 'schedule', time: '21:00', days: [] })
  })
  it('weekday and weekly schedules', () => {
    const a = parseWorkflow('Every weekday at 7:30 am show my tasks', NOW); expect(a.status === 'ready' && a.draft.trigger).toEqual({ type: 'schedule', time: '07:30', days: [1, 2, 3, 4, 5] })
    const b = parseWorkflow('Every Sunday at 6 pm show my weekly report', NOW); expect(b.status === 'ready' && b.draft.trigger).toEqual({ type: 'schedule', time: '18:00', days: [0] })
  })
  it('asks instead of guessing when the time is missing or ambiguous', () => {
    expect(parseWorkflow('Every day show my tasks', NOW).status).toBe('ask')
    expect(parseWorkflow('Every day at 8 show my tasks', NOW).status).toBe('ask')
  })
  it('"If I win, increase AI difficulty" → chess.finished with result=win', () => {
    const r = parseWorkflow('If I win, increase AI difficulty', NOW)
    expect(r.status === 'ready' && r.draft.trigger).toEqual({ type: 'event', event: 'chess.finished', filter: { result: 'win' } })
    expect(r.status === 'ready' && r.draft.steps[0]).toMatchObject({ action: 'setChessDifficulty', params: { delta: 1 } })
  })
  it('"When I complete a chess game analyse mistakes and create a training task"', () => {
    const r = parseWorkflow('When I complete a chess game analyse mistakes and create a training task', NOW); expect(r.status).toBe('ready'); if (r.status !== 'ready') return
    expect(r.draft.trigger).toMatchObject({ type: 'event', event: 'chess.finished' })
    expect(r.draft.steps.map((s) => s.action)).toEqual(['analyseChessGame', 'createTask']); expect(r.draft.steps[0].params).toEqual({ gameId: '{{payload.gameId}}' })
  })
  it('compound request → play, wait for the finish, save the result, remind', () => {
    const r = parseWorkflow('Play chess with me, save the result and remind me to practise tomorrow at 9 am', NOW); expect(r.status).toBe('ready'); if (r.status !== 'ready') return
    expect(r.draft.immediate).toBe(true)
    expect(r.draft.steps.map((s) => s.action)).toEqual(['startChessMatch', 'getGameProgress', 'createNote', 'createReminder'])
    expect(r.draft.steps[1].awaitEvent?.event).toBe('chess.finished'); expect(r.draft.steps[3].dependsOn).toEqual(['s3'])
  })
  it('compound request asks for the missing reminder time', () => {
    const r = parseWorkflow('Play chess with me, save the result and remind me to practise tomorrow', NOW); expect(r.status).toBe('ask')
  })
  it('single requests are not workflows; unsupported clauses are refused honestly', () => {
    expect(parseWorkflow('Remind me to buy milk tomorrow at 9 am', NOW).status).toBe('none')
    expect(parseWorkflow('Open Sudoku', NOW).status).toBe('none')
    expect(parseWorkflow('Every morning at 8 order a pizza', NOW).status).toBe('error')
  })
})

let unreg: (() => void) | null = null
function mountChess(id: string) {
  unreg?.(); const g = new Chess()
  unreg = registerChess({ gameId: id, getFen: () => g.fen(), getSans: () => g.history(), getTurn: () => g.turn(), getPlayerColor: () => 'w', isActive: () => true, isThinking: () => false, playMove: () => ({ ok: false, error: 'n/a' }), undo: () => false, resign: () => true, setAiLevel: () => true, getAiLevel: () => 3, markCasual: () => {}, togglePause: () => {} } as ChessBridge)
}

describe('workflows through the assistant', () => {
  beforeEach(async () => {
    await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); bus.clear(); window.location.hash = '#/'
    await useApp.getState().reload(); await usePA.getState().load(); setPreprocessor(workflowPreprocess)
    setNavigator((to) => { window.location.hash = `#${to}`; const m = /^\/play\?game=(.+)$/.exec(to); if (m) setTimeout(() => mountChess(m[1]), 20) })
    await engine.start({ tickMs: 0 })
  })

  it('an automation needs confirmation, then is stored, enabled and scheduled', async () => {
    const ask = await handleMessage('Every morning at 8 show my tasks', { now: NOW })
    expect(ask.pendingConfirm).toBe(true); expect(await engine.list()).toHaveLength(0)
    const done = await handleMessage('yes', { now: NOW })
    expect(done.text).toMatch(/is on/i)
    const [w] = await engine.list(); expect(w.enabled).toBe(true); expect(new Date(w.nextRunAt!).getHours()).toBe(8)
  })

  it('"no" creates nothing', async () => {
    await handleMessage('Every morning at 8 show my tasks', { now: NOW }); await handleMessage('no', { now: NOW })
    expect(await engine.list()).toHaveLength(0)
  })

  it('missing time is asked, then the answer completes the automation', async () => {
    const q = await handleMessage('Every day show my tasks', { now: NOW }); expect(q.text).toMatch(/what time/i)
    const c = await handleMessage('7 AM', { now: NOW }); expect(c.pendingConfirm).toBe(true)
    await handleMessage('yes', { now: NOW }); expect((await engine.list())[0].trigger).toMatchObject({ time: '07:00' })
  })

  it('"If I win, increase AI difficulty" really raises the level when a game is won (and not when lost)', async () => {
    await handleMessage('If I win, increase AI difficulty', { now: NOW }); await handleMessage('yes', { now: NOW })
    const before = useApp.getState().settings.defaultLevel
    bus.emit('chess.finished', { gameId: 'g1', result: 'loss', reason: 'mate', moves: 20, opponent: 'SF' })
    await new Promise((r) => setTimeout(r, 80)); expect(useApp.getState().settings.defaultLevel).toBe(before)
    bus.emit('chess.finished', { gameId: 'g2', result: 'win', reason: 'mate', moves: 25, opponent: 'SF' })
    await new Promise((r) => setTimeout(r, 150)); expect(useApp.getState().settings.defaultLevel).toBe(Math.min(8, before + 1))
  })

  it('"When I complete a chess game … create a training task" creates a real task after the game ends', async () => {
    await handleMessage('When I finish a chess game create a training task', { now: NOW }); await handleMessage('yes', { now: NOW })
    bus.emit('chess.finished', { gameId: 'g3', result: 'loss', reason: 'mate', moves: 30, opponent: 'SF' })
    await new Promise((r) => setTimeout(r, 150))
    expect(usePA.getState().tasks.some((t) => /practise tactics/i.test(t.title))).toBe(true)
  })

  it('compound: play chess, save the result, remind — continues automatically when the game ends', async () => {
    const r = await handleMessage('Play chess with me, save the result and remind me to practise tomorrow at 9 am', { now: new Date() })
    expect(r.ok).toBe(true); expect(window.location.hash).toContain('/play')
    expect(usePA.getState().notes).toHaveLength(0); expect(usePA.getState().reminders).toHaveLength(0)       // nothing is faked early
    bus.emit('chess.finished', { gameId: 'g9', result: 'draw', reason: 'stalemate', moves: 40, opponent: 'SF' })
    await new Promise((r2) => setTimeout(r2, 250))
    expect(usePA.getState().notes.some((n) => /draw/i.test(n.title))).toBe(true); expect(usePA.getState().reminders).toHaveLength(1)
  })

  it('the same finished game never triggers an automation twice', async () => {
    await handleMessage('When I finish a chess game create a training task', { now: NOW }); await handleMessage('yes', { now: NOW })
    const e = { gameId: 'dup', result: 'win' as const, reason: 'mate', moves: 10, opponent: 'SF' }
    bus.emit('chess.finished', e); bus.emit('chess.finished', e)
    await new Promise((r) => setTimeout(r, 200)); expect(usePA.getState().tasks.filter((t) => /practise tactics/i.test(t.title))).toHaveLength(1)
  })
})
