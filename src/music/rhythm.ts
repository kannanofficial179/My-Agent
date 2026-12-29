/** The rhythm of a file that is on this device, measured from its sound: beats a minute, and how loud and busy it is (0–1). */
export interface Rhythm { bpm?: number; energy: number }
const RATE = 11025, HOP = 256

/** Pure: `x` is one channel at `rate`. The beat is where the rises in loudness repeat most regularly, between 60 and 180 a minute. */
export function rhythmOf(x: Float32Array, rate = RATE): Rhythm {
  const n = Math.floor(x.length / HOP), loud = new Float32Array(n); let sum = 0
  for (let i = 0; i < n; i++) { let e = 0; for (let k = i * HOP; k < (i + 1) * HOP; k++) e += x[k] * x[k]; loud[i] = Math.log10(1e-6 + e / HOP); sum += e }
  const db = 10 * Math.log10(1e-9 + sum / Math.max(1, n * HOP)), energy = Math.min(1, Math.max(0, (db + 32) / 24))
  const rise = new Float32Array(n); let mean = 0; for (let i = 1; i < n; i++) { rise[i] = Math.max(0, loud[i] - loud[i - 1]); mean += rise[i] / n }
  for (let i = 0; i < n; i++) rise[i] -= mean
  const perMin = (60 * rate) / HOP, at = (lag: number) => { let s = 0; for (let i = lag; i < n; i++) s += rise[i] * rise[i - lag]; return s / (n - lag) }
  const self = n > 1 ? at(0) : 0; if (self <= 1e-9 || n < perMin / 60 * 8) return { energy }
  const from = Math.floor(perMin / 180), to = Math.ceil(perMin / 60), score: number[] = []; for (let lag = from - 1; lag <= to + 1; lag++) score[lag] = at(lag)
  let best = -1, top = -Infinity
  for (let lag = from; lag <= to; lag++) { const bpm = perMin / lag, s = score[lag] * Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2); if (s > top) { top = s; best = lag } }   // people tap near 115 when it could be half or double
  if (score[best] < self * 0.08) return { energy }                                     // no steady beat
  const [a, b, c] = [score[best - 1], score[best], score[best + 1]], bend = a - 2 * b + c
  return { bpm: Math.round(perMin / (best + (bend ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0))), energy }
}

/** Reads the middle 40 seconds of a file. Null when this browser can't decode it. */
export async function measure(file: Blob): Promise<Rhythm | null> {
  if (typeof OfflineAudioContext === 'undefined' || file.size > 25 * 1024 * 1024) return null
  try {
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer()), x = sound.getChannelData(0), len = Math.min(x.length, 40 * RATE), from = Math.floor((x.length - len) / 2)
    return rhythmOf(x.subarray(from, from + len))
  } catch { return null }
}
/** How far apart two tempos feel, 0–1. Double or half time feels the same. */
export const tempoGap = (a: number, b: number) => Math.min(1, Math.min(...[1, 2, 0.5].map((k) => Math.abs(a - b * k))) / 25)
