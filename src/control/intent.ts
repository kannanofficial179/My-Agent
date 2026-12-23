/** Pure parsing of the chess and session commands Chromium Control understands. */
export type ControlIntent =
  | { kind: 'chess-start'; side: 'w' | 'b'; levelId?: number }
  | { kind: 'chess-continue' }
  | { kind: 'pause' } | { kind: 'resume' } | { kind: 'stop' } | { kind: 'explain' } | { kind: 'status' }

const LEVEL_WORDS: [RegExp, number][] = [[/\bbeginner\b/, 1], [/\b(easy)\b/, 2], [/\bcasual\b/, 3], [/\bintermediate\b/, 4], [/\badvanced\b/, 5], [/\bexpert\b/, 6], [/\bmaster\b/, 7], [/\bgrand ?master\b/, 8]]
export function levelFrom(t: string): number | undefined {
  const n = /\blevel\s*([1-8])\b/.exec(t); if (n) return Number(n[1])
  return LEVEL_WORDS.find(([re]) => re.test(t))?.[1]
}

/** `running`: something is in progress, which makes bare "stop" / "pause" / "resume" mean this session. */
export function parseControl(raw: string, opts: { running: boolean; hasChess: boolean }): ControlIntent | null {
  const t = raw.toLowerCase().replace(/\s+/g, ' ').trim()
  if (opts.running) {
    if (/^(?:please )?(?:stop|cancel|abort|halt|kill)\b(?!.*\b(?:music|song|timer|alarm|focus|video|playing music)\b)/.test(t) || /\bstop (?:chromium control|bobo|the automation|playing|the game|chess|everything)\b/.test(t)) return { kind: 'stop' }
    if (/^(?:please )?pause\b(?!.*\b(?:music|song|video)\b)/.test(t)) return { kind: 'pause' }
    if (/^(?:please )?(?:resume|continue|carry on|go on)\b/.test(t)) return { kind: 'resume' }
  }
  if (opts.hasChess && /\b(explain|why)\b.*\b(last|that|previous|your)\b.*\bmove\b|\bwhy did you (?:play|move|choose)\b|\bexplain (?:that|your last) move\b/.test(t)) return { kind: 'explain' }
  if (opts.hasChess && /\b(?:how is|what'?s|status of)\b.*\b(?:game|chess|match)\b/.test(t)) return { kind: 'status' }
  const chessWords = /\b(chess|stockfish|the ai|chess ai|engine|opponent|beat|defeat|win)\b/.test(t)
  const side = /\b(?:act as|play(?:ing)? as|be|take|go as|as)\s+(white|black)\b/.exec(t)?.[1]
  if (side && chessWords && !/\b(note|task|reminder|budget)\b/.test(t)) return { kind: 'chess-start', side: side === 'white' ? 'w' : 'b', levelId: levelFrom(t) }
  if (/\b(beat|defeat|play against|play vs|versus)\b.*\b(chess )?(ai|engine|stockfish)\b/.test(t) && /\bchess|stockfish|engine\b/.test(t)) return { kind: 'chess-start', side: 'w', levelId: levelFrom(t) }
  if (/^(?:please )?(?:continue|resume|keep) (?:playing|the (?:chess )?(?:game|match)|chess)\b/.test(t)) return { kind: 'chess-continue' }
  return null
}

/** Marks a message as an explicit request to run visibly through the interface. */
export const MARKER = /\b(?:use|with|via|through)\s+(?:the\s+)?(?:chromium|browser)\s+control\b[\s,:-]*(?:to\s+)?|\bchromium control\b[\s,:-]*(?:to\s+)?|^\s*(?:control|automate|operate)\s*[:,-]\s*|\b(?:and )?(?:let me )?watch (?:you|it)(?: do (?:it|this))?\b[\s,:-]*/i
export const hasMarker = (t: string) => MARKER.test(t)
export const stripMarker = (t: string) => t.replace(MARKER, ' ').replace(/\s+/g, ' ').trim()
