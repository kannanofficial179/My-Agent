/**
 * GamingActivityAdapter for the one game Hobbay may both observe fully and play: its own chess board.
 * LEARN reads the person's saved moves, IMITATE picks the engine-checked candidate closest to how they play, IMPROVE lowers how
 * much quality is given up for style. It never replays old games: every choice is made for the position on the board.
 */
import { Chess, type Move, type Square } from 'chess.js'
import { winPct } from '@/lib/analysis'
import type { GameRecord } from '@/db/types'
import type { InfoLine } from '@/engine/uci'
import { confidence, decay } from './infer'
import type { GameReview, Preference } from './types'

/** Rates over the person's own moves in one game. */
export interface Features { moves: number; captures: number; checks: number; forward: number; pawns: number; exposed: number; quiet: number; castledAt: number | null; queenAt: number | null; trades: number; first: string }
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 } as const
interface Traits { capture: boolean; check: boolean; forward: boolean; pawn: boolean; exposed: boolean; castle: boolean }
/** Facts about one move. `exposed`: the piece lands where a cheaper enemy piece attacks it. */
export function traits(m: Move): Traits {
  const c = new Chess(m.after), them = m.color === 'w' ? 'b' : 'w', rank = Number(m.to[1]), v = VALUE[m.promotion ?? m.piece]
  const attackers = c.attackers(m.to as Square, them).map((s) => VALUE[c.get(s)!.type])
  return { capture: m.isCapture() || m.isEnPassant(), check: c.isCheck(), forward: m.color === 'w' ? rank >= 5 : rank <= 4, pawn: m.piece === 'p', exposed: attackers.some((a) => a < v) && !(m.captured && VALUE[m.captured] >= v), castle: m.isKingsideCastle() || m.isQueensideCastle() }
}
export function featuresOf(sans: string[], side: 'w' | 'b', startFen: string): Features {
  const c = new Chess(startFen), f: Features = { moves: 0, captures: 0, checks: 0, forward: 0, pawns: 0, exposed: 0, quiet: 0, castledAt: null, queenAt: null, trades: 0, first: '' }; let prev: Move | null = null
  for (const san of sans) {
    const m = c.move(san)
    if (m.color === side) {
      const t = traits(m); f.moves++; if (f.moves === 1) f.first = m.san
      if (t.capture) f.captures++; if (t.check) f.checks++; if (t.forward) f.forward++; if (t.pawn) f.pawns++; if (t.exposed) f.exposed++; if (!t.capture && !t.check) f.quiet++
      if (t.castle && f.castledAt === null) f.castledAt = f.moves; if (m.piece === 'q' && f.queenAt === null) f.queenAt = f.moves
      if (t.capture && prev?.isCapture() && prev.to === m.to) f.trades++
    }
    prev = m
  }
  return f
}

export interface Style { games: number; moves: number; capture: number; check: number; forward: number; pawn: number; exposed: number; /** Moves the person has chosen before, by position. */ book: Map<string, Map<string, number>>; /** Moves that turned out badly there. */ avoid: Map<string, Set<string>> }
const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

export function buildStyle(reviews: GameReview[], games: GameRecord[]): Style {
  const sum = (k: keyof Features) => reviews.reduce((s, r) => s + Number(r.features[k] ?? 0), 0), n = Math.max(1, sum('moves'))
  const s: Style = { games: reviews.length, moves: sum('moves'), capture: sum('captures') / n, check: sum('checks') / n, forward: sum('forward') / n, pawn: sum('pawns') / n, exposed: sum('exposed') / n, book: new Map(), avoid: new Map() }
  for (const r of reviews) {
    const g = games.find((x) => x.id === r.gameId); if (!g?.playerColor) continue
    const c = new Chess(g.startFen); for (const san of g.sans.slice(0, 40)) { const k = key(c.fen()), m = c.move(san); if (m.color !== g.playerColor) continue; const b = s.book.get(k) ?? new Map<string, number>(); const u = m.from + m.to + (m.promotion ?? ''); b.set(u, (b.get(u) ?? 0) + 1); s.book.set(k, b) }
    for (const x of r.mistakes) { const a = s.avoid.get(key(x.fen)) ?? new Set<string>(); a.add(x.uci); s.avoid.set(key(x.fen), a) }
  }
  return s
}

/** The profile rows. Values come from fixed cut-offs, and the evidence line always shows the numbers behind them. */
export function chessPreferences(reviews: GameReview[], now = Date.now()): Preference[] {
  if (reviews.length < 1) return []
  const s = buildStyle(reviews, []), w = reviews.reduce((a, r) => a + decay(r.at, now, 90), 0), last = Math.max(...reviews.map((r) => r.at)), P = (x: number) => `${Math.round(x * 100)}%`
  // agreement: how alike the games are on the measure the label is based on
  const alike = (f: (r: GameReview) => number) => { const xs = reviews.map(f), m = xs.reduce((a, b) => a + b, 0) / xs.length, sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length); return Math.max(.2, 1 - sd / Math.max(.08, m + .05)) }
  const row = (attribute: string, label: string, value: string, f: (r: GameReview) => number, evidence: string, count = s.moves): Preference => ({ kind: 'preference', id: `pref:gaming:chess:${attribute}`, adapter: 'gaming', attribute: `chess:${attribute}`, label, value, confidence: confidence(alike(f), w), count, sessions: reviews.length, evidence, lastAt: last, origin: 'inferred', term: reviews.length >= 3 ? 'long-term' : 'temporary', halfLife: 90 })
  const forcing = (r: GameReview) => (r.features.captures + r.features.checks) / Math.max(1, r.features.moves), force = s.capture + s.check, out: Preference[] = []
  const style = force >= .38 && s.forward >= .3 ? 'Aggressive' : force <= .22 && s.forward <= .28 ? 'Defensive' : force >= .3 ? 'Tactical' : 'Balanced'
  out.push(row('playstyle', 'Playing style', style, forcing, `${P(s.capture)} of your moves were captures, ${P(s.check)} gave check and ${P(s.forward)} went into the opponent’s half.`))
  out.push(row('movement', 'Movement', s.forward >= .4 ? 'Fast and forward' : s.forward >= .27 ? 'Controlled' : 'Cautious', (r) => r.features.forward / Math.max(1, r.features.moves), `${P(s.forward)} of ${s.moves} moves went into the opponent’s half.`))
  out.push(row('risk', 'Risk tolerance', s.exposed >= .09 ? 'High' : s.exposed >= .04 ? 'Medium' : 'Low', (r) => r.features.exposed / Math.max(1, r.features.moves), `${P(s.exposed)} of your moves put a piece where a cheaper one could take it.`))
  const trade = reviews.reduce((a, r) => a + r.features.trades, 0) / reviews.length
  out.push(row('trades', 'Exchanges', trade >= 4 ? 'Trades pieces readily' : trade >= 2 ? 'Trades when offered' : 'Keeps pieces on', (r) => r.features.trades / 8, `${trade.toFixed(1)} recaptures a game on average.`))
  const castled = reviews.filter((r) => r.features.castledAt !== null), avg = castled.length ? castled.reduce((a, r) => a + r.features.castledAt!, 0) / castled.length : 0
  out.push(row('king', 'King safety', castled.length * 2 < reviews.length ? 'Often leaves the king in the centre' : avg <= 9 ? 'Castles early' : 'Castles late', (r) => (r.features.castledAt === null ? 0 : 1), `Castled in ${castled.length} of ${reviews.length} games${castled.length ? `, around move ${Math.round(avg)}` : ''}.`, reviews.length))
  const first = new Map<string, number>(); for (const r of reviews) if (r.features.first) first.set(r.features.first, (first.get(r.features.first) ?? 0) + 1); const fav = [...first].sort((a, b) => b[1] - a[1])[0]
  if (fav && reviews.length >= 3 && fav[1] * 2 >= reviews.length) out.push(row('opening', 'First move', fav[0], (r) => (r.features.first === fav[0] ? 1 : 0), `Played first in ${fav[1]} of ${reviews.length} games.`, reviews.length))
  return out
}

export type Growth = 'preserve' | 'improve' | 'gradual'
/** Winning chance (in points) that may be given up to stay in style. Gradual starts loose and tightens over ten games. */
export const allowance = (g: Growth, playedSoFar: number) => (g === 'improve' ? 3 : g === 'preserve' ? 12 : Math.max(3, 12 - playedSoFar * .9))

export interface Choice { uci: string; why: string; learned: boolean }
/** Picks among the engine's own candidates. `corrected` holds what the person said their style is, which outranks the counts. */
export function choose(fen: string, lines: InfoLine[], s: Style, allow: number, corrected: Record<string, string> = {}): Choice | null {
  const c = new Chess(fen), cands = lines.filter((l) => l.pv?.[0]).map((l) => { const u = l.pv[0], m = new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return { u, m, win: winPct(l.mate !== undefined ? (l.mate > 0 ? 10_000 : -10_000) : l.cp ?? 0), t: traits(m), mate: l.mate } })
  if (!cands.length || !c.turn()) return null
  const best = cands.reduce((a, b) => (b.win > a.win ? b : a)), book = s.book.get(key(fen)), bad = s.avoid.get(key(fen))
  if (best.mate !== undefined && best.mate > 0) return { uci: best.u, learned: false, why: 'It forces checkmate, so style did not matter.' }
  const aim = { ...s }, style = corrected['chess:playstyle'], risk = corrected['chess:risk']
  if (/aggress/i.test(style ?? '')) { aim.capture = Math.max(aim.capture, .32); aim.check = Math.max(aim.check, .14); aim.forward = Math.max(aim.forward, .45) } else if (/defens/i.test(style ?? '')) { aim.capture = Math.min(aim.capture, .15); aim.check = Math.min(aim.check, .03); aim.forward = Math.min(aim.forward, .2) }
  if (/high/i.test(risk ?? '')) aim.exposed = Math.max(aim.exposed, .12); else if (/low/i.test(risk ?? '')) aim.exposed = 0
  // typical rates for ordinary play; a trait the person shows more often than that pulls towards it, less often pushes away
  const usual = { capture: .22, check: .06, forward: .3, exposed: .05, pawn: .28 }
  const pull = (has: boolean, mine: number, norm: number) => (has ? Math.max(-1, Math.min(1, (mine - norm) / norm)) : 0)
  const scored = cands.filter((x) => best.win - x.win <= allow).filter((x) => !bad?.has(x.u) || x === best).map((x) => {
    const seen = book?.get(x.u) ?? 0, fit = pull(x.t.capture, aim.capture, usual.capture) + pull(x.t.check, aim.check, usual.check) + pull(x.t.forward, aim.forward, usual.forward) + pull(x.t.exposed, aim.exposed, usual.exposed) * 1.5 + pull(x.t.pawn, aim.pawn, usual.pawn) * .5 + (seen ? 1.5 + Math.min(2, seen * .5) : 0)
    return { ...x, seen, fit, score: fit * 3 - (best.win - x.win) }
  }).sort((a, b) => b.score - a.score)
  const pick = scored[0] ?? { ...best, seen: 0, fit: 0 }, cost = Math.max(0, best.win - pick.win)
  const like = [pick.t.check && aim.check > usual.check && 'you like giving check', pick.t.capture && aim.capture > usual.capture && 'you often capture when you can', pick.t.forward && aim.forward > usual.forward && 'you push into the other half'].filter(Boolean)
  const learned = pick.seen > 0 || like.length > 0 && pick.u !== best.u
  const why = pick.seen ? `You have played ${pick.m.san} in this exact position ${pick.seen} time${pick.seen > 1 ? 's' : ''}` : like.length ? `${pick.m.san} fits your style: ${like.join(' and ')}` : `${pick.m.san} is simply the strongest move here; nothing in your style pointed elsewhere`
  const skipped = cands.some((x) => x.u !== pick.u && bad?.has(x.u)) ? ' It also avoids a move that went badly for you here before.' : ''
  return { uci: pick.u, learned, why: `${why}.${cost > .5 ? ` It gives up about ${cost.toFixed(1)} points of winning chance compared with the engine’s first choice.` : ''}${skipped}` }
}

export interface Tip { text: string; evidence: string; confidence: number }
export function improvements(reviews: GameReview[]): Tip[] {
  const out: Tip[] = [], n = reviews.length; if (n < 2) return out
  const conf = confidence(1, n), phases = ['opening', 'middlegame', 'endgame'].map((p) => { const k = reviews.reduce((a, r) => a + (r.phases[p]?.n ?? 0), 0); return { p, k, acc: k ? reviews.reduce((a, r) => a + (r.phases[p]?.acc ?? 0) * (r.phases[p]?.n ?? 0), 0) / k : 0 } }).filter((x) => x.k >= 8).sort((a, b) => a.acc - b.acc)
  if (phases.length > 1 && phases.at(-1)!.acc - phases[0].acc >= 4) out.push({ text: `Your ${phases[0].p} is the weakest part. Take longer there.`, evidence: `${Math.round(phases[0].acc)}% accuracy over ${phases[0].k} moves, against ${Math.round(phases.at(-1)!.acc)}% in the ${phases.at(-1)!.p}.`, confidence: conf })
  const risky = reviews.reduce((a, r) => a + r.mistakes.filter((m) => { try { return traits(new Chess(m.fen).move(m.san)).exposed } catch { return false } }).length, 0), total = reviews.reduce((a, r) => a + r.mistakes.length, 0)
  if (risky >= 2) out.push({ text: 'Before moving, check whether a cheaper piece can take the one you are placing.', evidence: `${risky} of your ${total} serious mistakes in ${n} games did that.`, confidence: conf })
  const missed = reviews.reduce((a, r) => a + r.missedWins, 0); if (missed >= 2) out.push({ text: 'When you are clearly ahead, look for checks and captures first.', evidence: `You missed a winning continuation ${missed} times in ${n} games.`, confidence: conf })
  const same = new Map<string, { n: number; san: string }>(); for (const r of reviews) for (const m of r.mistakes) { const k = `${key(m.fen)}|${m.uci}`; same.set(k, { n: (same.get(k)?.n ?? 0) + 1, san: m.san }) }
  for (const x of same.values()) if (x.n >= 2) { out.push({ text: `You repeated the same mistake, ${x.san}, in the same position.`, evidence: `It happened in ${x.n} games. Play Like Me already avoids it.`, confidence: conf }); break }
  return out
}
