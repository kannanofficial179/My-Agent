import type { Level as SudokuLevel } from '@/games/sudoku/logic'

/* Bridges let the agent act on the LIVE game a user is looking at. Games register on mount and unregister on unmount. */

export interface ChessBridge {
  gameId: string
  getFen(): string
  getSans(): string[]
  getTurn(): 'w' | 'b'
  getPlayerColor(): 'w' | 'b' | null
  isActive(): boolean
  isThinking(): boolean
  playMove(input: string): { ok: true; san: string } | { ok: false; error: string }
  undo(): boolean
  resign(): boolean
  setAiLevel(levelId: number): boolean
  getAiLevel(): number | null
  markCasual(): void
  togglePause(): void
}
let chess: ChessBridge | null = null
export const registerChess = (b: ChessBridge) => { chess = b; return () => { if (chess === b) chess = null } }
export const getChessBridge = () => chess
export async function waitForChess(timeoutMs = 4000, gameId?: string): Promise<ChessBridge | null> {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) { if (chess && (!gameId || chess.gameId === gameId)) return chess; await new Promise((r) => setTimeout(r, 50)) }
  return chess && (!gameId || chess.gameId === gameId) ? chess : null
}

export interface SudokuBridge {
  getState(): { n: number; level: SudokuLevel; puzzle: number[]; solution: number[]; grid: number[]; done: boolean }
  hint(): { explanation: string; idx: number; value: number } | null
  newPuzzle(n: 4 | 6 | 9, level: SudokuLevel): void
}
let sudoku: SudokuBridge | null = null
export const registerSudoku = (b: SudokuBridge) => { sudoku = b; return () => { if (sudoku === b) sudoku = null } }
export const getSudokuBridge = () => sudoku
export async function waitForSudoku(timeoutMs = 4000): Promise<SudokuBridge | null> {
  const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { if (sudoku) return sudoku; await new Promise((r) => setTimeout(r, 50)) } return sudoku
}

/** One-shot request the next-opened game consumes (e.g. "give me another hard Sudoku"). */
export interface GameRequest { gameId: string; level?: string; size?: number; fresh?: boolean; /** NeuroQuest: which game to start, whether timed, today's daily quest, or which screen to open. */ mode?: string; timed?: boolean; daily?: boolean; view?: 'dash' | 'continue' }
let pending: GameRequest | null = null
export const setGameRequest = (r: GameRequest | null) => { pending = r }
export const consumeGameRequest = (gameId: string): GameRequest | null => { if (pending && pending.gameId === gameId) { const r = pending; pending = null; return r } return null }
