import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useGameSession } from './useGameSession'
import type { GameRecord } from '@/db/types'

vi.mock('@/engine/browser', () => ({ getPlayEngine: async () => ({ stop: () => {} }), getAnalysisEngine: async () => ({}), resetEngine: async () => {} }))
vi.mock('@/engine/ai', () => ({ chooseAiMove: async () => ({ uci: 'e7e5' }) }))
vi.mock('./sound', () => ({ soundForMove: () => {}, sfx: new Proxy({}, { get: () => () => {} }), configureSound: () => {} }))
afterEach(cleanup)

const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const game = {
  id: 'g', mode: 'ai', playerColor: 'w', status: 'active', startFen: start, fen: start, sans: [], rated: false, result: '*',
  white: { name: 'me' }, black: { name: 'ai', levelId: 3 }, createdAt: 0, updatedAt: 0, durationMs: 0,
} as unknown as GameRecord

it('the AI still replies while the player is looking back at earlier moves, and does not end the review', async () => {
  const { result } = renderHook(() => useGameSession(game))
  act(() => { result.current.onUserMove({ from: 'e2', to: 'e4' }) })
  act(() => { result.current.setViewPly(0) })
  await waitFor(() => expect(result.current.game.sans).toEqual(['e4', 'e5']), { timeout: 3000 })
  expect(result.current.viewPly).toBe(0)
})
