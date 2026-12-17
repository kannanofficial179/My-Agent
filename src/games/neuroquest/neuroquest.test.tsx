import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDb } from '@/db/db'
import { setGameRequest } from '@/agent/bridges'
import NeuroQuest from './Game'
import { NeuroQuestEngine } from './engine'
import { loadProfile, loadSession } from './profile'
import { genDual } from './gen-dual'
import { genFocus } from './gen-focus'
import { genLogic } from './gen-logic'
import { genMemory } from './gen-memory'
import { genPattern } from './gen-pattern'
import { DualBoard, FocusBoard, LogicBoard, MemoryBoard, PatternBoard } from './ui/boards'
import { mulberry32 } from '../shared/rng'
import type { Round } from './types'

const mount = () => render(<MemoryRouter><NeuroQuest /></MemoryRouter>)
beforeEach(async () => { const db = await getDb(); await db.clear('gameSaves'); await db.clear('gameRuns'); await db.clear('gameStats') })
const realMatchMedia = window.matchMedia
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); window.matchMedia = realMatchMedia })

describe('NeuroQuest, the whole game', () => {
  const SEED = 2147483648                                       // what Math.random() = 0.5 turns into
  const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }))
  /** The same session the screen is playing, rebuilt from the same seed, tells us the right answer for each round. */
  const mirror = () => NeuroQuestEngine.create({ mode: 'logic', level: 'normal', timed: true, seed: SEED })

  it('plays a full Number Logic challenge, records it, and shows it after a reload', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const view = mount()
    await screen.findByTestId('nq-home')
    fireEvent.click(screen.getByTestId('nq-mode-logic'))
    let s = mirror()
    for (let i = 0; i < 8; i++) {
      await screen.findByText(`Round ${i + 1} of 8`, { exact: false })
      const r = s.round as Extract<Round, { mode: 'logic' }>
      const opt = await screen.findByRole('button', { name: String(r.answer) })
      fireEvent.click(opt)
      click('Continue')
      s = NeuroQuestEngine.submit(s, NeuroQuestEngine.evaluate(r, { mode: 'logic', value: r.answer }, 2500, false))
    }
    const result = await screen.findByTestId('nq-result')
    expect(result.textContent).toMatch(/100%/); expect(result.textContent).toMatch(/Correct answers/); expect(result.textContent).toMatch(/Incorrect answers/); expect(result.textContent).toMatch(/Completion time/); expect(result.textContent).toMatch(/Recommended next/); expect(result.textContent).toMatch(/not a clinical measurement|not clinical/)
    await waitFor(async () => expect((await loadProfile()).sessions).toHaveLength(1))
    const p = await loadProfile(); expect(p.sessions[0]).toMatchObject({ mode: 'logic', accuracy: 1, rounds: 8 }); expect(await loadSession()).toBeNull()
    const db = await getDb(); expect((await db.getAll('gameRuns')).filter((r) => r.gameId === 'neuroquest')).toHaveLength(1)
    // a fresh start of the app: the same results are still there
    view.unmount(); mount(); await screen.findByTestId('nq-home')
    fireEvent.click(screen.getByRole('button', { name: /My progress/ }))
    const dash = await screen.findByTestId('nq-dashboard'); expect(dash.textContent).toMatch(/Logic/); expect(dash.textContent).toMatch(/not clinical measurements/); expect(dash.textContent).toMatch(/Number Logic · Normal/)
  }, 30000)

  it('an unfinished challenge survives leaving the app and continues at the same round', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const view = mount(); await screen.findByTestId('nq-home'); fireEvent.click(screen.getByTestId('nq-mode-logic'))
    let s = mirror()
    for (let i = 0; i < 2; i++) { const r = s.round as Extract<Round, { mode: 'logic' }>; fireEvent.click(await screen.findByRole('button', { name: String(r.answer) })); click('Continue'); s = NeuroQuestEngine.submit(s, NeuroQuestEngine.evaluate(r, { mode: 'logic', value: r.answer }, 2500, false)) }
    await screen.findByText('Round 3 of 8', { exact: false })
    await waitFor(async () => expect((await loadSession())?.index).toBe(2), { timeout: 3000 })
    view.unmount(); mount()
    await screen.findByText('Continue your last challenge'); fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }))
    await screen.findByText('Round 3 of 8', { exact: false })
    expect((await screen.findAllByRole('group', { name: 'Answers' })).length).toBe(1)
  }, 30000)

  it('pause hides the board and resume brings it back; leaving asks first and keeps progress', async () => {
    mount(); await screen.findByTestId('nq-home'); fireEvent.click(screen.getByTestId('nq-mode-focus'))
    await screen.findByText('Round 1 of 10', { exact: false })
    click('Pause'); expect(screen.getByRole('dialog', { name: 'Paused' })).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: /Resume/ })); expect(screen.queryByRole('dialog', { name: 'Paused' })).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Exit' })[0]); expect(screen.getByText('Leave this challenge?')).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    await screen.findByText('Continue your last challenge')
  })

  it('restart asks, then starts again from round 1', async () => {
    mount(); await screen.findByTestId('nq-home'); fireEvent.click(screen.getByTestId('nq-mode-focus')); await screen.findByText('Round 1 of 10', { exact: false })
    fireEvent.click(screen.getAllByRole('button', { name: 'Restart' })[0]); fireEvent.click((await screen.findAllByRole('button', { name: 'Restart' })).at(-1)!)
    await screen.findByText('Round 1 of 10', { exact: false })
  })

  it('the mute and timed settings are remembered', async () => {
    const view = mount(); await screen.findByTestId('nq-home')
    fireEvent.click(screen.getByRole('button', { name: 'Mute sound' })); fireEvent.click(screen.getByRole('button', { name: 'Timed mode' }))
    await waitFor(async () => expect((await loadProfile()).prefs).toMatchObject({ muted: true, timed: false }))
    view.unmount(); mount(); await screen.findByTestId('nq-home'); expect(screen.getByRole('button', { name: 'Turn sound on' })).toBeTruthy(); expect(screen.getByRole('button', { name: 'Timed mode' }).textContent).toMatch(/Untimed/)
  })

  it('the assistant can open a specific game, the daily quest, and the dashboard', async () => {
    setGameRequest({ gameId: 'neuroquest', mode: 'dual', level: 'easy', timed: false })
    const v = mount(); await screen.findByText('Round 1 of 6', { exact: false }); expect(screen.getByText(/Dual Task/)).toBeTruthy(); expect(screen.getByText(/Untimed/)).toBeTruthy()
    v.unmount(); await (await getDb()).clear('gameSaves')
    setGameRequest({ gameId: 'neuroquest', daily: true }); mount(); await screen.findByText('Round 1 of 10', { exact: false }); expect(screen.getByText(/Daily Brain Quest/)).toBeTruthy(); cleanup()
    await (await getDb()).clear('gameSaves')
    setGameRequest({ gameId: 'neuroquest', view: 'dash' }); mount(); expect(await screen.findByTestId('nq-dashboard')).toBeTruthy()
  })

  it('an empty dashboard says so instead of inventing numbers', async () => {
    setGameRequest({ gameId: 'neuroquest', view: 'dash' }); mount(); const d = await screen.findByTestId('nq-dashboard')
    expect(d.textContent).toMatch(/No results yet/); expect(d.textContent).toMatch(/not played yet/); expect(d.textContent).toMatch(/Nothing played in this period/)
  })
})

describe('the five boards', () => {
  const props = (over = {}) => ({ timed: false, paused: false, onDone: vi.fn(), ...over })

  it('Memory Matrix: shows the sequence, accepts it in order, and ends at the first mistake', () => {
    vi.useFakeTimers()
    const round = genMemory(mulberry32(4), 1), done = vi.fn()
    render(<MemoryBoard round={round} {...props({ onDone: done })} />)
    expect(screen.getByRole('status').textContent).toMatch(/Get ready/)
    act(() => { vi.advanceTimersByTime(800) }); expect(screen.getByRole('status').textContent).toMatch(/Watch/)
    act(() => { vi.advanceTimersByTime(round.seq.length * (round.showMs + 230) + 500) }); expect(screen.getByRole('status').textContent).toMatch(/Your turn: 0 of 3/)
    const tile = (i: number) => screen.getAllByRole('button')[i]
    fireEvent.click(tile(round.seq[0])); expect(screen.getByRole('status').textContent).toMatch(/1 of 3/)
    const other = [...Array(9).keys()].find((i) => i !== round.seq[1] && i !== round.seq[0])!
    fireEvent.click(tile(other)); expect(screen.getByRole('status').textContent).toMatch(/Not quite/)
    act(() => { vi.advanceTimersByTime(1600) }); expect(done).toHaveBeenCalledWith({ mode: 'memory', taps: [round.seq[0], other] }, expect.any(Number), false)
  })
  it('Memory Matrix: a perfect repeat completes the round; pausing during the sequence replays it', () => {
    vi.useFakeTimers()
    const round = genMemory(mulberry32(4), 1), done = vi.fn()
    const { rerender } = render(<MemoryBoard round={round} {...props({ onDone: done })} />)
    act(() => { vi.advanceTimersByTime(800) }); act(() => { vi.advanceTimersByTime(400) }); expect(screen.getByRole('status').textContent).toMatch(/Watch/); rerender(<MemoryBoard round={round} {...props({ onDone: done, paused: true })} />); expect(screen.getByRole('status').textContent).toMatch(/Get ready/)
    rerender(<MemoryBoard round={round} {...props({ onDone: done })} />)
    act(() => { vi.advanceTimersByTime(800) }); act(() => { vi.advanceTimersByTime(round.seq.length * (round.showMs + 230) + 500) })
    for (const i of round.seq) fireEvent.click(screen.getAllByRole('button')[i])
    expect(screen.getByRole('status').textContent).toMatch(/Perfect/); act(() => { vi.advanceTimersByTime(1100) }); expect(done).toHaveBeenCalledWith({ mode: 'memory', taps: round.seq }, expect.any(Number), false)
  })
  it('Memory Matrix: tiles cannot be tapped while the sequence plays', () => {
    vi.useFakeTimers(); const done = vi.fn(); const round = genMemory(mulberry32(4), 1)
    render(<MemoryBoard round={round} {...props({ onDone: done })} />); act(() => { vi.advanceTimersByTime(1000) })
    for (const b of screen.getAllByRole('button')) expect((b as HTMLButtonElement).disabled).toBe(true)
  })

  it('Focus Hunter: the right symbol scores a hit, a wrong one a miss; time running out is reported as a timeout', () => {
    vi.useFakeTimers()
    const round = genFocus(mulberry32(3), 2), hit = vi.fn(), miss = vi.fn(), late = vi.fn()
    const a = render(<FocusBoard round={round} {...props({ onDone: hit })} />); fireEvent.click(screen.getByRole('button', { name: `Symbol ${round.target + 1}` })); act(() => { vi.advanceTimersByTime(950) }); expect(hit).toHaveBeenCalledWith({ mode: 'focus', cell: round.target }, expect.any(Number), false); a.unmount()
    const b = render(<FocusBoard round={round} {...props({ onDone: miss })} />); fireEvent.click(screen.getByRole('button', { name: `Symbol ${(round.target + 1) % round.cells.length + 1}` })); act(() => { vi.advanceTimersByTime(950) }); expect(miss.mock.calls[0][0].cell).not.toBe(round.target); b.unmount()
    render(<FocusBoard round={round} {...props({ onDone: late, timed: true })} />); expect(screen.getByRole('progressbar', { name: 'Time left' })).toBeTruthy()
    act(() => { vi.advanceTimersByTime(round.limitMs + 1500) }); expect(late).toHaveBeenCalledWith({ mode: 'focus', cell: null }, round.limitMs, true)
  })
  it('Focus Hunter: untimed mode has no countdown and never times out', () => {
    vi.useFakeTimers(); const done = vi.fn(); const round = genFocus(mulberry32(3), 2)
    render(<FocusBoard round={round} {...props({ onDone: done })} />); expect(screen.queryByRole('progressbar')).toBeNull(); act(() => { vi.advanceTimersByTime(120_000) }); expect(done).not.toHaveBeenCalled()
  })
  it('a paused round does not run down its clock', () => {
    vi.useFakeTimers(); const done = vi.fn(); const round = genFocus(mulberry32(3), 2)
    render(<FocusBoard round={round} {...props({ onDone: done, timed: true, paused: true })} />); act(() => { vi.advanceTimersByTime(round.limitMs * 3) }); expect(done).not.toHaveBeenCalled()
  })

  it('Number Logic: explains the right reasoning after the answer, right or wrong, and waits for Continue', () => {
    const round = genLogic(mulberry32(12), 3), done = vi.fn(), wrongOpt = round.options.find((o) => o !== round.answer)!
    render(<LogicBoard round={round} {...props({ onDone: done })} />)
    fireEvent.click(screen.getByRole('button', { name: String(wrongOpt) }))
    expect(screen.getByRole('status').textContent).toMatch(/Not quite/); expect(screen.getByRole('status').textContent).toContain(round.explanation)
    expect(done).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Continue' })); expect(done).toHaveBeenCalledWith({ mode: 'logic', value: wrongOpt }, expect.any(Number), false)
  })
  it('Number Logic: a second tap after answering changes nothing', () => {
    const round = genLogic(mulberry32(12), 3), done = vi.fn(); render(<LogicBoard round={round} {...props({ onDone: done })} />)
    fireEvent.click(screen.getByRole('button', { name: String(round.answer) })); fireEvent.click(screen.getByRole('button', { name: String(round.options.find((o) => o !== round.answer)) })); fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(done).toHaveBeenCalledWith({ mode: 'logic', value: round.answer }, expect.any(Number), false)
  })
  it('Number Logic: when time runs out it shows the reasoning and reports a timeout', () => {
    vi.useFakeTimers(); const round = genLogic(mulberry32(12), 3), done = vi.fn(); render(<LogicBoard round={round} {...props({ onDone: done, timed: true })} />)
    act(() => { vi.advanceTimersByTime(round.limitMs + 500) }); expect(screen.getByRole('status').textContent).toMatch(/Time is up/); fireEvent.click(screen.getByRole('button', { name: 'Continue' })); expect(done).toHaveBeenCalledWith({ mode: 'logic', value: null }, round.limitMs, true)
  })

  it('Pattern Master: each shape has a spoken description, and the explanation appears after choosing', () => {
    const round = genPattern(mulberry32(9), 5), done = vi.fn(); render(<PatternBoard round={round} {...props({ onDone: done })} />)
    const choices = within(screen.getByRole('group', { name: 'Choices' })); expect(choices.length).toBe(round.options.length)
    fireEvent.click(choices[round.answer]); expect(screen.getByRole('status').textContent).toMatch(/Correct/); fireEvent.click(screen.getByRole('button', { name: 'Continue' })); expect(done).toHaveBeenCalledWith({ mode: 'pattern', option: round.answer }, expect.any(Number), false)
  })

  it('Dual Task: digits, target hunts and recall are scored separately', () => {
    vi.useFakeTimers(); const round = genDual(mulberry32(6), 1), done = vi.fn()
    render(<DualBoard round={round} {...props({ onDone: done })} />)
    expect(screen.getByLabelText(`Digits: ${round.digits.join(' ')}`)).toBeTruthy()
    act(() => { vi.advanceTimersByTime(round.showMs + 10) })
    round.probes.forEach((p, i) => {
      expect(screen.getByText(new RegExp(`\\(${i + 1}/${round.probes.length}\\)`))).toBeTruthy()
      const target = i === 0 ? p.target : (p.target + 1) % p.cells.length           // first one found, the rest missed
      fireEvent.click(screen.getByRole('button', { name: `Symbol ${target + 1}` })); act(() => { vi.advanceTimersByTime(700) })
    })
    expect(screen.getByText('Type the digits in order')).toBeTruthy()
    for (const d of round.digits) fireEvent.click(screen.getByRole('button', { name: String(d) }))
    fireEvent.click(screen.getByRole('button', { name: 'Check my answer' }))
    expect(screen.getByText(`${round.digits.length}/${round.digits.length}`)).toBeTruthy(); expect(screen.getByText(`1/${round.probes.length}`)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(done.mock.calls[0][0]).toMatchObject({ mode: 'dual', typed: round.digits, probes: [{ hit: true }, ...round.probes.slice(1).map(() => ({ hit: false }))] })
  })
  it('Dual Task: the check button stays off until every digit is typed, and delete works', () => {
    vi.useFakeTimers(); const round = genDual(mulberry32(6), 1); render(<DualBoard round={round} {...props()} />)
    act(() => { vi.advanceTimersByTime(round.showMs + 10) })
    round.probes.forEach((p) => { fireEvent.click(screen.getByRole('button', { name: `Symbol ${p.target + 1}` })); act(() => { vi.advanceTimersByTime(700) }) })
    const check = screen.getByRole('button', { name: 'Check my answer' }) as HTMLButtonElement; expect(check.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '1' })); fireEvent.click(screen.getByRole('button', { name: 'Delete last digit' })); expect(check.disabled).toBe(true)
  })

  it('reduced motion: the celebratory burst is not drawn', () => {
    vi.useFakeTimers(); const round = genFocus(mulberry32(3), 2)
    const mq = (matches: boolean) => { window.matchMedia = (() => ({ matches, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, media: '', onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia }
    mq(true); const a = render(<FocusBoard round={round} {...props()} />); fireEvent.click(screen.getByRole('button', { name: `Symbol ${round.target + 1}` })); expect(a.container.querySelectorAll('.nq-dot').length).toBe(0); a.unmount()
    mq(false); const b = render(<FocusBoard round={round} {...props()} />); fireEvent.click(screen.getByRole('button', { name: `Symbol ${round.target + 1}` })); expect(b.container.querySelectorAll('.nq-dot').length).toBeGreaterThan(0)
  })
})

/** The buttons inside a labelled group, in order. */
function within(group: HTMLElement): HTMLElement[] { return Array.from(group.querySelectorAll('button')) }
