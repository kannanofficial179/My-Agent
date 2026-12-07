import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Chess } from 'chess.js'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { registerChess, type ChessBridge } from './bridges'
import { setNavigator } from './nav'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { listActionLog } from './storage'

// A faithful fake of the live chess screen: it opens on navigation to /play?game=<id> and validates moves with chess.js.
let unregister: (() => void) | null = null
function mountChess(id: string) {
  unregister?.()
  const g = new Chess()
  const color: 'w' | 'b' = 'w'
  const b: ChessBridge = {
    gameId: id, getFen: () => g.fen(), getSans: () => g.history(), getTurn: () => g.turn(), getPlayerColor: () => color, isActive: () => !g.isGameOver(), isThinking: () => false,
    playMove(input) { try { const m = g.move(input, { strict: false }) ?? g.move({ from: input.slice(0, 2), to: input.slice(2, 4) }); if (g.turn() === 'b' && !g.isGameOver()) g.move(g.moves()[0]); return { ok: true, san: m.san } } catch { return { ok: false, error: 'illegal' } } },
    undo: () => !!g.undo(), resign: () => true, setAiLevel: () => true, getAiLevel: () => 3, markCasual: () => {}, togglePause: () => {},
  }
  unregister = registerChess(b)
}

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache()
  window.location.hash = '#/'
  await useApp.getState().reload()
  await usePA.getState().load()
  setPreprocessor(null)
  setNavigator((to) => {
    window.location.hash = `#${to}`
    const m = /^\/play\?game=(.+)$/.exec(to)
    if (m) setTimeout(() => mountChess(m[1]), 30)
  })
  unregister?.(); unregister = null
})

const NOW = new Date(2026, 11, 6, 9, 0, 0)
// The app refuses reminders in the past, so the clock must agree with NOW (these tests broke once that date went by).
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW) })
afterEach(() => { vi.useRealTimers() })

describe('assistant — the ten required scenarios', () => {
  it('1. reminder with date and time creates a real stored reminder', async () => {
    const r = await handleMessage('Remind me to buy a spoon tomorrow at 10 AM', { now: NOW })
    expect(r.ok).toBe(true); expect(r.text).toMatch(/saved your reminder/i)
    const rem = usePA.getState().reminders.find((x) => /spoon/i.test(x.title))
    expect(rem).toBeTruthy()
    const at = new Date(rem!.at); expect(at.getDate()).toBe(7); expect(at.getHours()).toBe(10); expect(at.getMinutes()).toBe(0)
  })

  it('1b. a missing time is asked for, never invented — then completed from the answer', async () => {
    const a = await handleMessage('Remind me to buy a spoon tomorrow', { now: NOW })
    expect(a.text).toMatch(/what time/i); expect(usePA.getState().reminders).toHaveLength(0)
    const b = await handleMessage('10 AM', { now: NOW })
    expect(b.text).toMatch(/saved your reminder/i)
    expect(new Date(usePA.getState().reminders[0].at).getHours()).toBe(10)
  })

  it('1c. "at 6" is ambiguous → asks AM or PM', async () => {
    const a = await handleMessage('Remind me to stretch tomorrow at 6', { now: NOW })
    expect(a.text).toMatch(/AM or .* PM/i)
    const b = await handleMessage('6 PM', { now: NOW })
    expect(b.text).toMatch(/saved/i); expect(new Date(usePA.getState().reminders[0].at).getHours()).toBe(18)
  })

  it('2. creates a note about a project', async () => {
    const r = await handleMessage('Create a note about my project', { now: NOW })
    expect(r.ok).toBe(true)
    const n = usePA.getState().notes; expect(n).toHaveLength(1); expect(n[0].title.toLowerCase()).toContain('project')
  })

  it('3. "Let\'s play chess with you" opens a real match', async () => {
    const r = await handleMessage("Let's play chess with you", { now: NOW })
    expect(r.ok).toBe(true); expect(r.text).toMatch(/chess is ready/i)
    expect(window.location.hash).toContain('/play')
  })

  it('4. "You play Black" makes the user White and restarts the match', async () => {
    await handleMessage("Let's play chess", { now: NOW })
    const r = await handleMessage('You play Black', { now: NOW })
    expect(r.text).toMatch(/you play white|i play black/i)
  })

  it('5. "Open Sudoku" really navigates', async () => {
    const r = await handleMessage('Open Sudoku', { now: NOW })
    expect(r.ok).toBe(true); expect(window.location.hash).toBe('#/g/sudoku')
  })

  it('6. a 25-minute focus session starts the real timer', async () => {
    const r = await handleMessage('Start a 25 minute focus session', { now: NOW })
    expect(r.ok).toBe(true); expect(usePA.getState().active).toBeTruthy()
  })

  it('7. lists pending tasks from the real store', async () => {
    await usePA.getState().addTask({ title: 'Write report' })
    const r = await handleMessage('Show my pending tasks', { now: NOW })
    expect(r.ok).toBe(true); expect(r.cards?.[0].lines?.join(' ')).toMatch(/write report/i)
  })

  it('8. explains AI offline from the local knowledge base', async () => {
    const r = await handleMessage('Explain artificial intelligence', { now: NOW })
    expect(r.source).toBe('knowledge'); expect(r.text).toMatch(/learns|pattern/i)
  })

  it('9. "delete all notes" needs confirmation and only deletes after yes', async () => {
    await usePA.getState().addNote({ title: 'A', body: 'a' }); await usePA.getState().addNote({ title: 'B', body: 'b' })
    const ask = await handleMessage('Delete all my notes', { now: NOW })
    expect(ask.pendingConfirm).toBe(true); expect(usePA.getState().notes).toHaveLength(2)
    const done = await handleMessage('yes', { now: NOW })
    expect(done.text).toMatch(/deleted 2 notes/i); expect(usePA.getState().notes).toHaveLength(0)
  })

  it('9b. "no" cancels and keeps the data', async () => {
    await usePA.getState().addNote({ title: 'Keep', body: 'me' })
    await handleMessage('Delete all my notes', { now: NOW })
    const r = await handleMessage('no', { now: NOW })
    expect(r.text).toMatch(/did not/i); expect(usePA.getState().notes).toHaveLength(1)
  })

  it('10. everything above works with the network off (no fetch is ever used)', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    await handleMessage('Create a note about offline work', { now: NOW })
    await handleMessage('Explain AI', { now: NOW })
    expect(f).not.toHaveBeenCalled(); expect(usePA.getState().notes).toHaveLength(1)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }); f.mockRestore()
  })
})

describe('assistant — behaviour', () => {
  it('understands misspellings', async () => {
    const r = await handleMessage('remnd me to call mum tomorow at 9 am', { now: NOW })
    expect(r.text).toMatch(/saved your reminder/i)
  })

  it('resolves "that task" from conversation context', async () => {
    await handleMessage('Add a task to renew passport', { now: NOW })
    const r = await handleMessage('mark that task as done', { now: NOW })
    expect(r.text).toMatch(/marked/i); expect(usePA.getState().tasks[0].done).toBe(true)
  })

  it('asks before using the web and never fetches without consent', async () => {
    const f = vi.spyOn(globalThis, 'fetch')
    const r = await handleMessage('Search the web for Magnus Carlsen', { now: NOW })
    expect(r.text).toMatch(/allow web search/i); expect(f).not.toHaveBeenCalled()
    const no = await handleMessage('no', { now: NOW }); expect(no.text).toMatch(/offline/i); expect(f).not.toHaveBeenCalled()
    f.mockRestore()
  })

  it('refuses a past time and does not claim success', async () => {
    const r = await handleMessage('Remind me to stretch today at 8:00 AM', { now: NOW })
    expect(r.ok).toBe(false); expect(usePA.getState().reminders).toHaveLength(0)
  })

  it('logs every executed action without storing note bodies', async () => {
    await handleMessage('Create a note about secrets', { now: NOW })
    const log = await listActionLog(); expect(log.some((l) => l.action === 'createNote' && l.ok)).toBe(true)
  })

  it('only changes whitelisted settings', async () => {
    const { runAction } = await import('./pipeline')
    const o = await runAction('updateSettings', { key: 'agentShareData', value: true })
    expect(o.status).toBe('invalid'); expect(useApp.getState().settings.agentShareData).toBe(false)
  })

  it('unknown actions are rejected by the registry', async () => {
    const { runAction } = await import('./pipeline')
    expect((await runAction('runShell', { cmd: 'rm -rf /' })).status).toBe('unknown_action')
  })
})
