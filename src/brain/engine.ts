/**
 * Brain practice: questions are generated on the spot from a seeded random source, so each one has exactly one checkable answer.
 * Difficulty runs 1–10 and adapts with how the person is doing. Scores describe practice only, never intelligence.
 */
export type BrainGame = 'math' | 'digits' | 'series' | 'odd'
export const BRAIN_GAMES: { id: BrainGame; name: string; blurb: string; kind: 'number' | 'text' }[] = [
  { id: 'math', name: 'Mental math', blurb: 'Quick arithmetic that grows with you.', kind: 'number' },
  { id: 'digits', name: 'Digit memory', blurb: 'Hold a string of digits in mind, then type it back.', kind: 'text' },
  { id: 'series', name: 'Number patterns', blurb: 'Find the next number in a sequence.', kind: 'number' },
  { id: 'odd', name: 'Odd one out', blurb: 'Spot the number that breaks the rule.', kind: 'number' },
]
export const MIN_LEVEL = 1, MAX_LEVEL = 10
export const clampLevel = (n: number) => Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.round(n)))

export interface Question { game: BrainGame; level: number; prompt: string; answer: string; /** Shown before answering (digit memory). */ show?: string; showMs?: number; hint: string }

export function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const int = (r: () => number, a: number, b: number) => a + Math.floor(r() * (b - a + 1))

export function makeQuestion(game: BrainGame, level: number, seed: number): Question {
  const L = clampLevel(level); const r = rng(seed)
  if (game === 'math') {
    const hi = 8 + L * 6
    if (L <= 3) { const a = int(r, 2, hi), b = int(r, 2, hi), plus = r() < 0.5; const [x, y] = plus || a >= b ? [a, b] : [b, a]; return { game, level: L, prompt: `${x} ${plus ? '+' : '−'} ${y}`, answer: String(plus ? x + y : x - y), hint: 'Work it out step by step.' } }
    if (L <= 6) { const a = int(r, 3, 6 + L * 2), b = int(r, 3, 12); return { game, level: L, prompt: `${a} × ${b}`, answer: String(a * b), hint: 'Split one number into tens and ones.' } }
    const a = int(r, 6, 9 + L), b = int(r, 4, 12), c = int(r, 5, 40); return { game, level: L, prompt: `${a} × ${b} + ${c}`, answer: String(a * b + c), hint: 'Multiply first, then add.' }
  }
  if (game === 'digits') {
    const n = 2 + Math.ceil(L * 0.7); let s = ''; for (let i = 0; i < n; i++) s += int(r, i === 0 ? 1 : 0, 9)
    return { game, level: L, prompt: 'Type the digits you just saw.', answer: s, show: s, showMs: 700 + n * 350, hint: 'Group them in pairs or threes.' }
  }
  if (game === 'series') {
    const start = int(r, 1, 9 + L)
    const kind = L <= 3 ? 'add' : L <= 6 ? (r() < 0.5 ? 'add2' : 'mul') : r() < 0.5 ? 'alt' : 'square'
    let seq: number[] = []
    if (kind === 'add') { const d = int(r, 2, 4 + L); seq = Array.from({ length: 6 }, (_, i) => start + d * i) }
    else if (kind === 'add2') { const d = int(r, 2, 5), e = int(r, 1, 3); let v = start; seq = [v]; for (let i = 1; i < 6; i++) { v += d + e * (i - 1); seq.push(v) } }
    else if (kind === 'mul') { const m = int(r, 2, 3); seq = Array.from({ length: 6 }, (_, i) => Math.max(1, start % 4 + 1) * m ** i) }
    else if (kind === 'alt') { const a = int(r, 2, 6), b = int(r, 1, 4); let v = start; seq = [v]; for (let i = 1; i < 6; i++) { v += i % 2 ? a : -b; seq.push(v) } }
    else seq = Array.from({ length: 6 }, (_, i) => (i + start % 5 + 1) ** 2)
    return { game, level: L, prompt: `${seq.slice(0, 5).join(', ')}, ?`, answer: String(seq[5]), hint: kind === 'mul' ? 'Look at how each number relates to the one before.' : 'Look at the gaps between numbers.' }
  }
  const mod = L <= 4 ? 2 : L <= 7 ? 3 : 5; const bad = int(r, 1, 3 + L * 4)
  // the four others share one remainder; the odd one has a different one, so there is exactly one answer
  const m = L <= 4 ? 2 : mod; const target = bad % m; const o = (target + int(r, 1, m - 1)) % m; const others: number[] = []; let guard = 0
  while (others.length < 4 && guard++ < 800) { const n = int(r, 1, 20 + L * 5); if (n % m === o && !others.includes(n) && n !== bad) others.push(n) }
  const all = [...others]; all.splice(int(r, 0, 4), 0, bad)
  return { game, level: L, prompt: `Which number does not belong? ${all.join(', ')}`, answer: String(bad), hint: L <= 4 ? 'Think odd and even.' : `Think about remainders when dividing by ${mod}.` }
}

export const checkAnswer = (q: Question, given: string) => given.replace(/[\s,]/g, '') === q.answer

/** Next level from one answer: two right in a row goes up, a miss goes down, a slow right answer waits. */
export function nextLevel(level: number, state: { streak: number }, correct: boolean, ms?: number, slowMs = 25000): { level: number; streak: number } {
  if (!correct) return { level: clampLevel(level - 1), streak: 0 }
  const streak = (ms !== undefined && ms > slowMs) ? 0 : state.streak + 1
  return streak >= 2 ? { level: clampLevel(level + 1), streak: 0 } : { level, streak }
}
