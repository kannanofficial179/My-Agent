import { describe, it, expect } from 'vitest'
import { SCENARIOS, scenarioOf, initialState, tryCross, solve, isWon, bankViolation, hintText, type State } from './logic'

const idx = (id: string, ...labels: string[]) => labels.map((l) => scenarioOf(id).entities.findIndex((e) => e.id === l))

describe('River crossing', () => {
  it('optimal solution lengths for the classic puzzles', () => {
    expect(solve(scenarioOf('wolf-goat-cabbage'), initialState(scenarioOf('wolf-goat-cabbage')))!.cost).toBe(7)
    expect(solve(scenarioOf('missionaries'), initialState(scenarioOf('missionaries')))!.cost).toBe(11)
    expect(solve(scenarioOf('jealous-husbands'), initialState(scenarioOf('jealous-husbands')))!.cost).toBe(11)
    expect(solve(scenarioOf('bridge-torch'), initialState(scenarioOf('bridge-torch')))!.cost).toBe(17)
  })
  it('following the solver’s moves through the rules engine always wins', () => {
    for (const sc of SCENARIOS) {
      let st = initialState(sc); const sol = solve(sc, st)!
      for (const g of sol.groups) { const r = tryCross(sc, st, g); expect(r.ok).toBe(true); if (r.ok) st = r.state }
      expect(isWon(st)).toBe(true)
      if (sc.limit) expect(st.elapsed).toBeLessThanOrEqual(sc.limit)
    }
  })
  it('wolf/goat/cabbage: forbidden configurations are rejected with the reason', () => {
    const sc = scenarioOf('wolf-goat-cabbage'); const st = initialState(sc)
    const bad = tryCross(sc, st, idx(sc.id, 'farmer', 'wolf')); expect(bad).toMatchObject({ ok: false }); expect((bad as { reason: string }).reason).toMatch(/goat would eat the cabbage/)
    expect(tryCross(sc, st, idx(sc.id, 'wolf'))).toMatchObject({ ok: false, reason: expect.stringMatching(/farmer/) })
    expect(tryCross(sc, st, [])).toMatchObject({ ok: false })
    expect(tryCross(sc, st, idx(sc.id, 'farmer', 'goat', 'wolf'))).toMatchObject({ ok: false, reason: expect.stringMatching(/holds at most/) })
    expect(tryCross(sc, st, idx(sc.id, 'farmer', 'goat')).ok).toBe(true)
  })
  it('missionaries & cannibals and jealous husbands enforce their bank rules', () => {
    const mc = scenarioOf('missionaries')
    expect(tryCross(mc, initialState(mc), idx(mc.id, 'm1', 'm2'))).toMatchObject({ ok: false })   // leaves 1 M vs 3 C
    expect(tryCross(mc, initialState(mc), idx(mc.id, 'c1', 'c2')).ok).toBe(true)
    const jh = scenarioOf('jealous-husbands')
    expect(bankViolation(jh, jh.entities.map((e) => (['w1', 'h2', 'w2'].includes(e.id) ? 1 : 0)))).toMatch(/Wife 1/)
  })
  it('bridge: crossings cost the slower walker’s time and exceeding 17 minutes is refused', () => {
    const sc = scenarioOf('bridge-torch'); let st: State = initialState(sc)
    const r = tryCross(sc, st, idx(sc.id, 'p1', 'p10')); expect(r.ok && r.state.elapsed).toBe(10)
    st = { ...st, elapsed: 10 }
    expect(tryCross(sc, { ...st, side: [1, 0, 0, 1], boat: 1 }, idx(sc.id, 'p1'))).toMatchObject({ ok: true })
    expect(tryCross(sc, { side: [0, 0, 0, 0], boat: 0, elapsed: 10, crossings: 1 }, idx(sc.id, 'p5', 'p10'))).toMatchObject({ ok: false })
  })
  it('hints describe the next move and detect dead ends', () => {
    const sc = scenarioOf('wolf-goat-cabbage'); expect(hintText(sc, initialState(sc))).toMatch(/Goat/)
    const bridge = scenarioOf('bridge-torch'); expect(hintText(bridge, { side: [0, 0, 0, 0], boat: 0, elapsed: 16, crossings: 5 })).toMatch(/no longer be completed/)
  })
})
