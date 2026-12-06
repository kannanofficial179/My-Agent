import raw from './puzzles.json'

export interface Puzzle {
  id: string
  fen: string
  solution: string[]          // UCI, alternating solver / opponent, starting with the solver
  themes: string[]
  goal: 'mate' | 'material' | 'defense'
  mateIn?: number
  rating: number              // estimated difficulty (see About)
  tier: 'beginner' | 'intermediate' | 'advanced'
  explanation: string
}

export const PUZZLES = raw as Puzzle[]

export const CATEGORIES: { id: string; label: string; theme: string }[] = [
  { id: 'all', label: 'All puzzles', theme: '' },
  { id: 'mate1', label: 'Mate in 1', theme: 'mateIn1' },
  { id: 'mate2', label: 'Mate in 2', theme: 'mateIn2' },
  { id: 'mate3', label: 'Mate in 3', theme: 'mateIn3' },
  { id: 'mate4', label: 'Mate in 4', theme: 'mateIn4' },
  { id: 'fork', label: 'Forks & double attacks', theme: 'fork' },
  { id: 'pin', label: 'Pins', theme: 'pin' },
  { id: 'skewer', label: 'Skewers', theme: 'skewer' },
  { id: 'discovered', label: 'Discovered attacks', theme: 'discoveredAttack' },
  { id: 'sacrifice', label: 'Sacrifices', theme: 'sacrifice' },
  { id: 'endgame', label: 'Endgame tactics', theme: 'endgame' },
  { id: 'defensive', label: 'Defensive moves', theme: 'defensive' },
  { id: 'material', label: 'Win material', theme: 'winMaterial' },
]

export const THEME_LABEL: Record<string, string> = {
  mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', mateIn4: 'Mate in 4', checkmate: 'Checkmate',
  fork: 'Fork', pin: 'Pin', skewer: 'Skewer', discoveredAttack: 'Discovered attack', doubleCheck: 'Double check',
  sacrifice: 'Sacrifice', endgame: 'Endgame', defensive: 'Defence', winMaterial: 'Win material', promotion: 'Promotion',
  backRankMate: 'Back-rank mate', smotheredMate: 'Smothered mate',
}

/** Coarse skill buckets used for "weakest / strongest" statistics. */
export const SKILL_THEMES = ['checkmate', 'fork', 'pin', 'skewer', 'discoveredAttack', 'sacrifice', 'endgame', 'defensive', 'winMaterial'] as const

export function dailyPuzzle(date = new Date()): Puzzle {
  const d = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)
  return PUZZLES[((d * 2654435761) >>> 0) % PUZZLES.length]
}

export function byId(id: string) { return PUZZLES.find((p) => p.id === id) }
