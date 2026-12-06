// Alarm sound: a short, soft two-note chime repeated until stopped. Synthesised with Web Audio — no audio files, works offline.
let ctx: AudioContext | null = null

function chime() {
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    if (ctx.state === 'suspended') void ctx.resume()
    const t0 = ctx.currentTime
    ;[[880, 0], [1175, 0.22]].forEach(([f, d]) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.22, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.6)
      o.connect(g).connect(ctx!.destination); o.start(t0 + d); o.stop(t0 + d + 0.65)
    })
  } catch { /* audio unavailable */ }
}

/** Starts repeating the chime; returns a function that stops it. */
export function startRinging(): () => void {
  chime()
  const id = setInterval(chime, 1800)
  return () => clearInterval(id)
}
