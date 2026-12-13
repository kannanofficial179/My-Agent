import { beforeEach, describe, expect, it } from 'vitest'
import { BRAIN_GAMES, checkAnswer, makeQuestion, nextLevel, type BrainGame } from './engine'
import { SESSION_LEN, useBrain } from './store'
import { getDb } from '@/db/db'

describe('brain engine', () => {
  it('every question has a single checkable answer, at every level', () => {
    for (const g of BRAIN_GAMES) for (let L = 1; L <= 10; L++) for (let s = 1; s <= 40; s++) {
      const q = makeQuestion(g.id, L, s * 97 + L)
      expect(checkAnswer(q, q.answer)).toBe(true); expect(q.prompt.length).toBeGreaterThan(3)
      if (g.id === 'odd') { const nums = q.prompt.split('?')[1].split(',').map((x) => Number(x)); const mod = L <= 4 ? 2 : L <= 7 ? 3 : 5; const rem = nums.map((n) => n % mod); const odd = Number(q.answer); const others = nums.filter((n) => n !== odd); expect(new Set(others.map((n) => n % mod)).size).toBe(1); expect(odd % mod).not.toBe(others[0] % mod); expect(nums).toHaveLength(5); void rem }
    }
  })
  it('is repeatable for a seed, and harder levels give larger work', () => {
    expect(makeQuestion('math', 4, 5)).toEqual(makeQuestion('math', 4, 5))
    expect(makeQuestion('digits', 9, 1).answer.length).toBeGreaterThan(makeQuestion('digits', 1, 1).answer.length)
  })
  it('adapts: two right go up, a miss goes down, a slow answer waits, bounds hold', () => {
    expect(nextLevel(3, { streak: 1 }, true, 3000)).toEqual({ level: 4, streak: 0 })
    expect(nextLevel(3, { streak: 0 }, true, 3000)).toEqual({ level: 3, streak: 1 })
    expect(nextLevel(3, { streak: 1 }, true, 60000)).toEqual({ level: 3, streak: 0 })
    expect(nextLevel(3, { streak: 1 }, false)).toEqual({ level: 2, streak: 0 })
    expect(nextLevel(1, { streak: 0 }, false).level).toBe(1); expect(nextLevel(10, { streak: 1 }, true, 1).level).toBe(10)
  })
})

describe('brain sessions', () => {
  beforeEach(async () => { useBrain.setState({ sessions: [], active: null, loaded: false }); await (await getDb()).clear('brainSessions') })
  it('saves a finished session, and the next one starts at the level reached', async () => {
    const g: BrainGame = 'math'; let q = useBrain.getState().start(g, 2); let last
    for (let i = 0; i < SESSION_LEN; i++) { last = await useBrain.getState().answer(q.answer); if (last.next) q = last.next }
    expect(last?.done).toBeTruthy(); expect(last!.done!.correct).toBe(SESSION_LEN)
    expect(await (await getDb()).getAll('brainSessions')).toHaveLength(1)
    expect(useBrain.getState().levelFor(g)).toBe(last!.done!.levelEnd); expect(last!.done!.levelEnd).toBeGreaterThan(2)
  })
  it('wrong answers lower the level and never go below 1; shift changes difficulty on request', async () => {
    useBrain.getState().start('series', 1); const r = await useBrain.getState().answer('nope'); expect(r.correct).toBe(false); expect(useBrain.getState().active?.level).toBe(1)
    useBrain.getState().shift(+2); expect(useBrain.getState().active?.level).toBe(3); useBrain.getState().shift(-5); expect(useBrain.getState().active?.level).toBe(1)
  })
  it('refuses an answer when no game is running', async () => { await expect(useBrain.getState().answer('1')).rejects.toThrow(/No brain game/) })
})
