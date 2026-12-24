/** Universal learning: one model for every activity. Games, reading, video and shopping differ only in their adapter. */
export type AdapterId = 'social' | 'video' | 'reading' | 'research' | 'shopping' | 'navigation' | 'productivity' | 'gaming' | 'custom'
/** Watch and learn only · also adapt answers and suggestions · also carry out saved methods when asked. */
export type Mode = 'observe' | 'assist' | 'automate'
export type Source = 'chrome' | 'reader' | 'chess'

/** What a person did, as seen. Never page contents: a page is reduced to these facts and dropped. */
export interface Observation {
  kind: 'observation'; id: string; owner?: string; session: string; at: number
  adapter: AdapterId; source: Source; site: string
  /** Path only, never a query string. */ url?: string; title: string
  ms: number
  /** skipped / glanced / engaged are measured from time; completed only when the page itself shows an end position. */
  signal: 'skipped' | 'glanced' | 'engaged' | 'completed'
  topics: string[]; language?: string; words?: number; query?: string
}
export type Origin = 'inferred' | 'confirmed' | 'corrected' | 'rejected'
export interface Preference {
  kind: 'preference'; id: string; owner?: string
  adapter: AdapterId; attribute: string; label: string; value: string
  confidence: number; count: number; sessions: number
  evidence: string; lastAt: number
  origin: Origin
  term: 'temporary' | 'long-term'
  /** Days after which an unconfirmed observation counts half. Null: kept until the person changes it. */ halfLife: number | null
}
export interface LearnSession { kind: 'session'; id: string; owner?: string; adapter: AdapterId | 'any'; source: Source; sites: string[]; startedAt: number; endedAt?: number; observed: number; status: 'learning' | 'paused' | 'ended'; why?: string; summary?: string }
/** A repeated path the person approved as “my usual method”. Only ordinary page visits. */
export interface Method { kind: 'method'; id: string; owner?: string; site: string; steps: { title: string; url: string }[]; seen: number; status: 'suggested' | 'approved' | 'dismissed'; at: number }
/** Findings from chess games, with the version of the person's style in force. */
export interface GameReview { kind: 'game'; id: string; owner?: string; gameId: string; at: number; session: string; features: import('./chessStyle').Features; mistakes: { fen: string; uci: string; san: string; loss: number; phase: string }[]; phases: Record<string, { n: number; acc: number }>; missedWins: number; result: 'win' | 'loss' | 'draw' }
export type BehaviourRow = Observation | Preference | LearnSession | Method | GameReview
