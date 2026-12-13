export type FetchState = 'ok' | 'blocked' | 'failed' | 'snippet'
export interface Source {
  /** Position in the answer's citation list, from 1. */
  n: number
  title: string; url: string; domain: string
  snippet: string
  published?: string
  thumbnail?: string
  /** `ok`: page text was read. `snippet`: only the search provider's excerpt is available. */
  state: FetchState
  reason?: string
  /** Readable page text. Untrusted: shown as plain text only, never run or obeyed. */
  text?: string
}
export interface AnswerPoint { text: string; sources: number[] }
export interface Conflict { a: number; b: number; note: string }
export interface Research {
  id: string; query: string; at: number
  /** `live`: a web search provider answered. `wikipedia`: no provider is set up, so only Wikipedia was searched. */
  mode: 'live' | 'wikipedia'
  queries: string[]
  sources: Source[]
  answer: AnswerPoint[]
  conflicts: Conflict[]
  related: string[]
  /** Anything the person should know: pages that could not be read, limits hit, provider missing. */
  notes: string[]
  /** Newest published date among the sources, when any gave one. */
  newest?: string
}
export interface ResearchPrefs { enabled: boolean; language: string; safe: 'off' | 'moderate' | 'strict'; depth: 'quick' | 'standard' | 'deep'; recent: boolean; preferred: string[] }
export const DEFAULT_PREFS: ResearchPrefs = { enabled: false, language: 'en', safe: 'moderate', depth: 'standard', recent: false, preferred: [] }
export const DEPTH = { quick: { queries: 1, pages: 2 }, standard: { queries: 2, pages: 4 }, deep: { queries: 3, pages: 6 } } as const
