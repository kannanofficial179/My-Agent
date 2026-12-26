/**
 * AnimationStateManager: the one place that decides which transformation Bobo's orb shows, wherever it appears.
 * It has no story of its own. The phase is derived from the ActivityStatusManager (what a chat turn is doing) and the
 * Bobo Control store (what the executor is doing); Control wins while a run is live, so the orb and the
 * Control border (which follows the same store) always tell the same story.
 * `motion` holds the matching numbers, advanced once per frame and read by every surface, so they move in step too.
 */
import { create } from 'zustand'
import { useActivity } from '@/agent/activity'
import { ORB, type Stage } from '@/agent/narrator'
import { useControl } from '@/control/store'
import { useApp } from '@/store/app'
import type { BorderState } from '@/control/types'

export type OrbState = 'idle' | 'listening' | 'analysing' | 'searching' | 'retrieving' | 'planning' | 'executing' | 'connecting' | 'verifying' | 'responding' | 'speaking' | 'muted' | 'error'
export type Phase = 'idle' | 'activating' | 'analysing' | 'searching' | 'planning' | 'executing' | 'navigating' | 'typing' | 'saving' | 'verifying' | 'paused' | 'completed' | 'error'
export type Source = 'chat' | 'control' | null
export type Intensity = 'subtle' | 'normal' | 'cinematic'

/** Which motion goes with a status line from the ActivityStatusManager. */
export function orbStateFor(status: string | null): OrbState {
  if (!status) return 'idle'
  if (/connection/i.test(status)) return 'connecting'
  if (/^(?:Verifying|Checking whether)/.test(status)) return 'verifying'
  if (/^(?:Searching|Looking|Discovering|Exploring|Finding)/.test(status)) return 'searching'
  if (/^(?:Retrieving|Reading)/.test(status)) return 'retrieving'
  if (/^(?:Designing|Building|Breaking|Organising|Coordinating|Configuring|Understanding your workflow)/.test(status)) return 'planning'
  if (/^(?:Understanding|Thinking|Analysing|Checking|Resolving|Comparing|Evaluating|Reviewing)/.test(status)) return 'analysing'
  if (/^(?:Writing|Preparing a response|Preparing suggestions|Finalising)/.test(status)) return 'responding'
  return 'executing'
}
const FROM_ORB: Partial<Record<OrbState, Phase>> = { analysing: 'analysing', searching: 'searching', retrieving: 'searching', connecting: 'searching', planning: 'planning', verifying: 'verifying', responding: 'analysing', executing: 'executing' }
const phaseOf = (text: string): Phase => FROM_ORB[orbStateFor(text)] ?? 'executing'
/** The stage the ActivityStatusManager reports; writing and making something each move in their own way. */
const FROM_STAGE = (s: Stage): Phase => (s === 'WRITING' ? 'typing' : s === 'WAITING_FOR_USER' ? 'paused' : FROM_ORB[ORB[s]] ?? 'executing')
const FROM_BORDER: Partial<Record<BorderState, Phase>> = { navigating: 'navigating', typing: 'typing', saving: 'saving', verifying: 'verifying', paused: 'paused' }

export const ACTIVATE_MS = 620
/** How long a finished run stays lit. The Control numbers match how long engine.ts keeps its border up. */
const HOLD = { completed: { chat: 1300, control: 1300 }, error: { chat: 1600, control: 2600 } }

interface AnimState { phase: Phase; source: Source; since: number; /** When a completed/error phase is over. */ until: number }
export const useAnimation = create<AnimState>(() => ({ phase: 'idle', source: null, since: 0, until: 0 }))

let timer: ReturnType<typeof setTimeout> | undefined
/** A finished or stopped Control run belongs to a chat turn that is still wrapping up: don't light up again for the tail of it. */
let muted = false
let chatLive = false

function enter(phase: Phase, source: Source) {
  const s = useAnimation.getState()
  if (s.phase === phase && s.source === source) return
  clearTimeout(timer); timer = undefined
  const now = Date.now()
  const hold = phase === 'completed' || phase === 'error' ? HOLD[phase][source ?? 'chat'] : 0
  useAnimation.setState({ phase, source, since: now, until: hold ? now + hold : 0 })
  if (phase === 'saving') kick(1)
  if (phase === 'activating') timer = setTimeout(() => { timer = undefined; sync() }, ACTIVATE_MS)
  // a Control run ends when the engine takes its border down, so only a chat turn needs its own clock
  if (hold && source === 'chat') timer = setTimeout(() => { timer = undefined; if (useAnimation.getState().phase === phase) enter('idle', null) }, hold)
}

function work(phase: Phase, source: 'chat' | 'control') {
  const s = useAnimation.getState()
  const resting = s.phase === 'idle' || s.phase === 'completed' || s.phase === 'error'
  if (resting) return enter('activating', source)
  if (s.phase === 'activating' && timer) { if (s.source !== source) useAnimation.setState({ source }); return }   // let the opening play; the real phase follows it
  enter(phase, source)
}

function sync() {
  const c = useControl.getState(), a = useActivity.getState()
  const wasChat = chatLive
  chatLive = a.text !== null
  if (!chatLive) muted = false

  if (c.border === 'stopped') { muted = chatLive; return enter('idle', null) }
  if (c.border === 'completed' || c.border === 'failed') { muted = chatLive; return enter(c.border === 'completed' ? 'completed' : 'error', 'control') }
  if (c.session === 'running' || c.session === 'paused') return work(FROM_BORDER[c.border] ?? phaseOf(c.activity), 'control')

  if (a.text !== null) { if (!muted) work(a.stage ? FROM_STAGE(a.stage) : phaseOf(a.text), 'chat'); else if (useAnimation.getState().source === 'control') enter('idle', null); return }
  const s = useAnimation.getState()
  if (s.source === 'chat' && wasChat && s.phase !== 'completed' && s.phase !== 'error') return a.ended === 'ok' ? enter('completed', 'chat') : a.ended === 'failed' ? enter('error', 'chat') : enter('idle', null)
  if (s.source === 'control') enter('idle', null)
}
useActivity.subscribe(sync)
useControl.subscribe((s, p) => { if (s.border !== p.border || s.session !== p.session || s.activity !== p.activity) sync() })

// ---------------------------------------------------------------- settings

export function fxSettings() {
  const s = useApp.getState().settings
  // like Bobo's original symbol, the orb keeps moving under the device's and the app's Reduce motion: a progress sign that stands
  // still reads as frozen. Those only take away the extras around it (`calm`); its own switch is what makes it `still`.
  const os = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  return { intensity: s.fxIntensity, calm: os || s.reducedMotion, still: s.fxReduceMotion }
}

// ---------------------------------------------------------------- motion

export interface Motion {
  /** Flow time: advances faster or slower with the phase, so a change of speed never jumps. */
  t: number; /** How far the body has flowed through its shapes. */ turn: number; morph: number
  energy: number; flow: number; particles: number; order: number; dark: number; warn: number
  kick: number; /** 0→1 across the completion pulse, 0 otherwise. */ pulse: number; breath: number
}
export const motion: Motion = { t: 0, turn: 0, morph: 0, energy: 0, flow: 0, particles: 0, order: 0, dark: 0, warn: 0, kick: 0, pulse: 0, breath: 1 }

/** speed (1 = parting and joining about once a second), energy, flow, particles, order, dark shapes */
const LOOK: Record<Phase, [number, number, number, number, number, number]> = {
  idle:       [.5, .4, 0, 0, 0, 0],
  activating: [1.4, 1, .5, .4, 0, .7],
  analysing:  [.85, .65, .2, 0, 0, 1],
  searching:  [1.2, .8, 1, 1, 0, .8],
  planning:   [.8, .7, .25, .2, 1, .9],
  executing:  [1.35, 1, .7, .5, 0, 1],
  navigating: [1.6, .9, 1.4, .8, 0, .9],
  typing:     [1, .7, .35, 0, 0, 1],
  saving:     [1.5, 1.1, .7, .6, 0, 1],
  verifying:  [.55, .5, .12, 0, .6, .9],
  paused:     [.12, .3, 0, 0, 0, .8],
  completed:  [1, 1, .3, .3, 0, .5],
  error:      [.6, .75, .1, 0, 0, .9],
}

/** A real event (a key typed, a button pressed, a save) lights the energy for a moment. */
let lastKick = 0
export function kick(amount: number) {
  const now = Date.now()
  if (amount < 1 && now - lastKick < 240) return
  lastKick = now; motion.kick = Math.max(motion.kick, amount)
}

/** The motion of every loading sign: always the same steady flow, with no sparks or streams. */
export const loading: Motion = { t: 0, turn: 0, morph: 1, energy: 1, flow: 0, particles: 0, order: 0, dark: 1, warn: 0, kick: 0, pulse: 0, breath: 1 }

let last = 0
const ease = (from: number, to: number, dt: number, rate: number) => from + (to - from) * (1 - Math.exp(-dt * rate))
/** Advance the shared motion to `now` (ms, Date.now clock). Safe to call from several surfaces: only the first call in a frame counts. */
export function advance(now: number, still = false, calm = false) {
  const dt = Math.min(.1, Math.max(0, (now - last) / 1000)); last = now
  loading.t += dt * LOOK.executing[0]; loading.turn += dt * LOOK.executing[0] * 1.4
  const { phase, since, until } = useAnimation.getState()
  const [speed, energy, flow, particles, order, dark] = LOOK[phase]
  const lit = phase !== 'idle' && !(until && now > until - 700)   // a finished run spends its last moments turning back
  const m = motion
  if (still) {
    // no movement at all: a still picture, breathing only in brightness
    Object.assign(m, { morph: lit ? 1 : 0, energy, flow: 0, particles: 0, order, dark, warn: phase === 'error' ? 1 : 0, kick: 0, pulse: 0, t: 4, turn: .6, breath: .86 + .14 * Math.sin(now / 900) })
    return
  }
  m.breath = 1
  m.t += dt * speed
  m.turn += dt * speed * 1.4
  m.morph = Math.min(1, Math.max(0, m.morph + dt / (lit ? ACTIVATE_MS / 1000 : phase === 'idle' ? .2 : .62) * (lit ? 1 : -1)))
  m.energy = ease(m.energy, energy, dt, 5); m.flow = ease(m.flow, calm ? 0 : flow, dt, 4); m.particles = ease(m.particles, calm ? 0 : particles, dt, 4)
  m.order = ease(m.order, order, dt, 3); m.dark = ease(m.dark, dark, dt, 4)
  m.warn = ease(m.warn, phase === 'error' ? 1 : 0, dt, 7)
  m.kick = calm ? 0 : m.kick * Math.exp(-dt * 4.5)
  m.pulse = phase === 'completed' && !calm ? Math.min(1, (now - since) / 900) : 0
}
export const atRest = () => useAnimation.getState().phase === 'idle' && motion.morph === 0

// ---------------------------------------------------------------- the shape

export const LOBES = 3
type Lobe = [x: number, y: number, radius: number]
/**
 * What the body passes through: it parts, pulls together, parts another way, and so on round the list. Each lobe keeps to its own
 * side, so the body changes shape in place and never turns. The lobes always overlap: one compact, round shape.
 */
const SHAPES: Lobe[][] = [
  [[-.11, .26, .36], [.15, -.25, .33], [.03, .00, .22]], [[-.09, .09, .44], [.12, -.10, .39], [.03, -.06, .33]],     // hourglass, joined
  [[-.28, .17, .32], [.30, .13, .26], [.02, -.29, .32]], [[-.13, .10, .41], [.16, .07, .36], [.02, -.15, .39]],      // three lobes, joined
  [[-.28, -.03, .35], [.27, .08, .32], [.00, -.06, .22]], [[-.11, .03, .44], [.13, .05, .40], [.00, -.10, .36]],     // side by side, joined
  [[-.20, .24, .29], [.28, -.06, .33], [-.12, -.28, .29]], [[-.12, .12, .40], [.15, .00, .41], [-.04, -.14, .38]],   // three lobes the other way, joined
]
/** The body at one moment. It runs along a smooth curve through the shapes: quicker while pulling together, softer while parting, never stopping. */
export function lobesAt(turn: number, order = 0): Lobe[] {
  const beat = turn * .7, at = (beat + .055 * Math.sin((beat - .25) * Math.PI * 2)) * 2, n = Math.floor(at), f = at - n, wild = 1 - .4 * order
  const key = (k: number) => SHAPES[(((n + k) % SHAPES.length) + SHAPES.length) % SHAPES.length]
  const [a, b, c, d] = [key(-1), key(0), key(1), key(2)]
  return a.map((_, i) => [0, 1, 2].map((k) => {
    const p = a[i][k], q = b[i][k], r = c[i][k], s = d[i][k]
    const v = q + .5 * f * (r - p + f * (2 * p - 5 * q + 4 * r - s + f * (3 * (q - r) + s - p)))
    // a little life of its own, at a rhythm that never lines up with the shapes
    return k === 2 ? v + .015 * Math.sin(turn * 1.7 + i * 1.9) : v * wild + .04 * Math.sin(turn * (2.8 + .5 * k) + i * 2.1)
  }) as Lobe)
}
