import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { atStep, beginTurn, cancelActivity, setActivity } from '@/agent/activity'
import { useControl } from '@/control/store'
import type { BorderState, SessionStatus } from '@/control/types'
import { useApp } from '@/store/app'
import { DEFAULT_SETTINGS } from '@/db/types'
import { ACTIVATE_MS, advance, atRest, fxSettings, kick, lobesAt, motion, useAnimation } from './manager'

const now = () => useAnimation.getState()
const control = (session: SessionStatus, border: BorderState, activity = '') => useControl.setState({ session, border, activity })
/** Let real time pass on the fake clock, drawing at 60 frames a second. */
const play = (ms: number, still = false) => { for (let t = 0; t < ms; t += 16) { vi.advanceTimersByTime(16); advance(Date.now(), still) } }

beforeEach(() => { vi.useFakeTimers(); control('ready', 'idle'); cancelActivity(); play(1000) })
afterEach(() => { cancelActivity(); control('off', 'idle'); vi.useRealTimers(); useApp.setState({ settings: { ...DEFAULT_SETTINGS } }) })

describe('a chat turn', () => {
  it('opens, follows the real status, pulses, and goes back to idle', () => {
    const done = beginTurn('why is the sky blue')
    expect(now()).toMatchObject({ phase: 'activating', source: 'chat' })
    play(ACTIVATE_MS + 50); expect(now().phase).toBe('analysing'); expect(motion.morph).toBe(1)
    setActivity('Searching your notes…'); expect(now().phase).toBe('searching')
    setActivity('Designing your automation…'); expect(now().phase).toBe('planning')
    setActivity('Saving your note…'); expect(now().phase).toBe('executing')
    setActivity('Checking whether the action succeeded…'); expect(now().phase).toBe('verifying')
    atStep(1, 2); expect(now().phase).toBe('verifying')
    done(); expect(now().phase).toBe('completed')
    play(1400); expect(now().phase).toBe('idle'); expect(motion.morph).toBe(0); expect(atRest()).toBe(true)
  })
  it('a failed turn warns, then returns', () => {
    const done = beginTurn('do it'); play(800); done('failed')
    expect(now().phase).toBe('error'); play(400); expect(motion.warn).toBeGreaterThan(.8)
    play(1400); expect(now().phase).toBe('idle'); play(1500); expect(motion.warn).toBeLessThan(.01)
  })
  it.each(['stop', 'question'])('%s shows no success pulse', (how) => {
    const done = beginTurn('do it'); play(800)
    if (how === 'stop') cancelActivity(); else done('quiet')
    expect(now().phase).toBe('idle')
  })
  it('a new message during the pulse starts a new transformation', () => {
    beginTurn('one')(); expect(now().phase).toBe('completed')
    beginTurn('two'); expect(now().phase).toBe('activating'); play(3000); expect(now().phase).toBe('analysing')
  })
})

describe('Chromium Control', () => {
  it('drives the shared state while it runs, and its turn does not light up again afterwards', () => {
    const done = beginTurn('use chromium control to create a note'); play(700)
    control('running', 'active', 'Starting'); expect(now().source).toBe('control')
    for (const b of ['navigating', 'typing', 'saving', 'verifying', 'paused'] as const) { control(b === 'paused' ? 'paused' : 'running', b); expect(now().phase).toBe(b) }
    control('running', 'active', 'Create note'); expect(now().phase).toBe('executing')
    control('ready', 'completed'); expect(now()).toMatchObject({ phase: 'completed', source: 'control' })
    play(1300); expect(motion.morph).toBe(0)
    control('ready', 'idle'); expect(now().phase).toBe('idle')
    done(); expect(now().phase).toBe('idle')
  })
  it('Stop is immediate, even during the opening', () => {
    beginTurn('use chromium control'); control('running', 'navigating'); expect(now().phase).toBe('activating')
    control('running', 'stopped'); expect(now().phase).toBe('idle')
    play(250); expect(motion.morph).toBe(0); expect(now().phase).toBe('idle')
  })
  it('a failure warns for as long as the engine shows it', () => {
    control('running', 'typing'); play(800); control('ready', 'failed'); play(2500); expect(now().phase).toBe('error')
    control('ready', 'idle'); expect(now().phase).toBe('idle')
  })
  it('switched off, chat still transforms Bobo', () => {
    control('off', 'idle'); beginTurn('hello'); play(700); expect(now()).toMatchObject({ phase: 'analysing', source: 'chat' })
  })
})

describe('motion', () => {
  it('flows without poses or pauses: no frozen frame, clear movement in every 0.16 s, no jumps', () => {
    const frame = 1.4 * .016, at = (n: number) => lobesAt(n * frame).flat()   // one 60 fps frame at normal speed
    const gap = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
    let slowest = 9, fastest = 0, window = 9
    for (let n = 0; n < 9000; n++) { const g = gap(at(n), at(n + 1)); slowest = Math.min(slowest, g); fastest = Math.max(fastest, g); window = Math.min(window, gap(at(n), at(n + 10))) }
    expect(slowest).toBeGreaterThan(.0015); expect(fastest).toBeLessThan(.03); expect(window).toBeGreaterThan(.015)
  })
  it('changes shape in place and never turns: each lobe keeps to its own side', () => {
    for (let t = 0; t < 60; t += .05) { const [left, right, low] = lobesAt(t); expect(left[0]).toBeLessThan(0); expect(right[0]).toBeGreaterThan(0); expect(low[1]).toBeLessThan(.08) }
  })
  it('parts and joins again and again', () => {
    const spread = Array.from({ length: 200 }, (_, i) => { const [a, b] = lobesAt(i * .05); return Math.hypot(a[0] - b[0], a[1] - b[1]) })
    expect(Math.max(...spread)).toBeGreaterThan(.5); expect(Math.min(...spread)).toBeLessThan(.32)
  })
  it('stays one compact body: every lobe overlaps the middle and none reaches far out', () => {
    for (let t = 0; t < 60; t += .05) for (const [x, y, rad] of lobesAt(t)) { expect(Math.hypot(x, y)).toBeLessThan(rad + .2); expect(Math.hypot(x, y) + rad).toBeLessThan(.86) }
  })
  it.each(['Verifying workflow results…', 'Designing your automation…', 'Saving your note…'])('keeps turning during “%s”', (line) => {
    beginTurn('x'); play(700); setActivity(line); play(500); const a = motion.turn; play(500); expect(motion.turn - a).toBeGreaterThan(.3)
  })
  it('Reduce motion on the device or in Hobbay keeps the flow and drops the extras', () => {
    useApp.setState({ settings: { ...DEFAULT_SETTINGS, reducedMotion: true } }); expect(fxSettings()).toMatchObject({ calm: true, still: false })
    const run = (ms: number) => { for (let t = 0; t < ms; t += 16) { vi.advanceTimersByTime(16); advance(Date.now(), false, true) } }
    beginTurn('x'); run(700); setActivity('Searching your notes…'); run(1000); const a = motion.turn; kick(1); run(500)
    expect(motion.turn - a).toBeGreaterThan(.5); expect(motion.kick).toBe(0); expect(motion.flow).toBeLessThan(.02); expect(motion.particles).toBeLessThan(.02)
  })
  it('a kick fades', () => { kick(1); expect(motion.kick).toBe(1); play(1200); expect(motion.kick).toBeLessThan(.02) })
  it('its own switch holds it still', () => {
    useApp.setState({ settings: { ...DEFAULT_SETTINGS, fxReduceMotion: true } }); expect(fxSettings().still).toBe(true)
    beginTurn('x'); play(1000, true); const { t, turn } = motion; kick(1); play(1000, true)
    expect(motion).toMatchObject({ t, turn, morph: 1, kick: 0, flow: 0, particles: 0 })
    cancelActivity(); play(20, true); expect(motion.morph).toBe(0)
  })
})
