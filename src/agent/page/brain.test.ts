import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handleMessage } from '../dialogue'
import { useBrain } from '@/brain/store'
import { getDb } from '@/db/db'

const NOW = new Date('2026-05-10T10:00:00')
const ask = (t: string) => handleMessage(t, { now: NOW })
beforeEach(async () => { vi.restoreAllMocks(); useBrain.setState({ sessions: [], active: null, loaded: false }); await (await getDb()).clear('brainSessions') })

describe('Bobo brain training', () => {
  it('starts a game, checks answers, adapts and saves the finished session', async () => {
    const r0 = await ask('play mental math'); expect(r0.text).toMatch(/Question 1 of 5/)
    for (let i = 0; i < 5; i++) { const a = useBrain.getState().active; if (!a) break; await ask(a.q.answer) }
    expect(useBrain.getState().active).toBeNull(); expect(await (await getDb()).getAll('brainSessions')).toHaveLength(1)
    expect((await ask('show my brain training progress')).text).toMatch(/Mental math: 1 session, 100% right/)
  })
  it('a wrong answer shows the real answer; harder and easier change the level', async () => {
    await ask('play number patterns'); const lv = useBrain.getState().active!.level
    const w = await ask('999999'); expect(w.text).toMatch(/Not quite\. The answer was/)
    const h = await ask('give me a harder one'); expect(h.text).toMatch(/Level/); expect(useBrain.getState().active!.level).toBeGreaterThanOrEqual(Math.min(10, Math.max(1, lv - 1)))
    const e = await ask('easier'); expect(e.text).toMatch(/Question|Already/)
  })
  it('stop ends it without saving; a number with no game running is not taken as an answer', async () => {
    await ask('play odd one out'); expect((await ask('stop')).text).toMatch(/not saved/); expect(useBrain.getState().active).toBeNull()
    expect(await (await getDb()).getAll('brainSessions')).toHaveLength(0)
    const r = await ask('42'); expect(r.text).not.toMatch(/Correct|Not quite/)
  })
  it('digit memory is asked backwards in chat, so it cannot be copied', async () => {
    const r = await ask('play digit memory'); expect(r.text).toMatch(/backwards/); const a = useBrain.getState().active!
    expect(a.q.answer).toBe([...a.q.prompt.split(': ')[1]].reverse().join(''))
  })
})
