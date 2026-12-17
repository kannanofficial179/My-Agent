import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

/** Each game is its own lazily loaded module, so games never share state or bundle weight. */
export const GAME_COMPONENTS: Record<string, LazyExoticComponent<ComponentType<{ daily?: boolean }>>> = {
  sudoku: lazy(() => import('./sudoku/Game')),
  minesweeper: lazy(() => import('./minesweeper/Game')),
  hanoi: lazy(() => import('./hanoi/Game')),
  sliding: lazy(() => import('./sliding/Game')),
  '2048': lazy(() => import('./game-2048/Game')),
  'lights-out': lazy(() => import('./lights-out/Game')),
  'memory-match': lazy(() => import('./memory-match/Game')),
  nonogram: lazy(() => import('./nonogram/Game')),
  sequence: lazy(() => import('./sequence/Game')),
  spatial: lazy(() => import('./spatial/Game')),
  river: lazy(() => import('./river/Game')),
  neuroquest: lazy(() => import('./neuroquest/Game')),
}
