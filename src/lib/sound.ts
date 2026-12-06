// Synthesised with the Web Audio API — no audio files, works fully offline.
let ctx: AudioContext | null = null
let enabled = true
let volume = 0.6

export function configureSound(on: boolean, vol: number) { enabled = on; volume = vol }

function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.2, delay = 0) {
  if (!enabled || volume <= 0) return
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    if (ctx.state === 'suspended') void ctx.resume()
    const t = ctx.currentTime + delay
    const o = ctx.createOscillator(); const g = ctx.createGain()
    o.type = type; o.frequency.setValueAtTime(freq, t)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(gain * volume, t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02)
  } catch { /* audio unavailable */ }
}

export const sfx = {
  move: () => tone(330, 0.07, 'triangle', 0.28),
  capture: () => { tone(200, 0.09, 'square', 0.18); tone(140, 0.12, 'triangle', 0.25, 0.02) },
  check: () => { tone(660, 0.08, 'sawtooth', 0.12); tone(880, 0.12, 'sawtooth', 0.12, 0.07) },
  castle: () => { tone(300, 0.06, 'triangle', 0.25); tone(380, 0.07, 'triangle', 0.25, 0.07) },
  end: () => { tone(523, 0.18, 'sine', 0.25); tone(392, 0.2, 'sine', 0.25, 0.15); tone(330, 0.3, 'sine', 0.25, 0.32) },
  win: () => { tone(523, 0.12, 'sine', 0.25); tone(659, 0.12, 'sine', 0.25, 0.1); tone(784, 0.25, 'sine', 0.25, 0.2) },
  correct: () => { tone(660, 0.1, 'sine', 0.22); tone(990, 0.16, 'sine', 0.22, 0.09) },
  wrong: () => { tone(180, 0.2, 'square', 0.15) },
}

export function soundForMove(m: { captured?: string; san: string }) {
  if (m.san.includes('#') ) sfx.end()
  else if (m.san.includes('+')) sfx.check()
  else if (m.san.startsWith('O-O')) sfx.castle()
  else if (m.captured) sfx.capture()
  else sfx.move()
}
