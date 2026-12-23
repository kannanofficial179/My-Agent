import type { LucideIcon } from 'lucide-react'
import { Crown, Grid3x3, Shapes, Layers, Bomb, Hash, Lightbulb, Move, Copy, ListOrdered, Waves, Box, Brain } from 'lucide-react'

export type Cat = 'strategy' | 'logic' | 'memory' | 'number' | 'spatial'
export const CAT_LABEL: Record<Cat, string> = { strategy: 'Strategy', logic: 'Logic', memory: 'Memory', number: 'Number', spatial: 'Spatial reasoning' }
export type DailyType = 'chess' | 'sudoku' | 'memory' | 'logic' | 'spatial'
export const DAILY_TYPES: { type: DailyType; title: string; gameId: string; blurb: string }[] = [
  { type: 'chess', title: 'Chess puzzle', gameId: 'chess', blurb: 'Today’s tactical puzzle' },
  { type: 'sudoku', title: 'Sudoku', gameId: 'sudoku', blurb: 'A fresh 6×6 grid, the same for everyone today' },
  { type: 'memory', title: 'Memory challenge', gameId: 'memory-match', blurb: 'Match 8 pairs in as few moves as you can' },
  { type: 'logic', title: 'Logical reasoning', gameId: 'sequence', blurb: 'Five sequence problems' },
  { type: 'spatial', title: 'Spatial reasoning', gameId: 'spatial', blurb: 'Five mental-rotation problems' },
]

export interface GameDef {
  id: string
  name: string
  blurb: string
  cats: Cat[]
  icon: LucideIcon
  route: string
  /** Intrinsic difficulty 1–5, shown on the card. */
  difficulty: 1 | 2 | 3 | 4 | 5
  levels: string[]
  rules: string[]
  /** What "best" means on the card. */
  best: 'time' | 'score' | 'moves'
  dailyType?: DailyType
}

export const GAMES: GameDef[] = [
  { id: 'chess', name: 'Chess', blurb: 'Play Intelligence, solve puzzles, analyse and learn.', cats: ['strategy'], icon: Crown, route: '/play', difficulty: 5, levels: [], best: 'score', dailyType: 'chess',
    rules: ['Checkmate the opponent’s king.'] },
  { id: 'sudoku', name: 'Sudoku', blurb: 'Fill the grid so every row, column and box holds each number once.', cats: ['logic', 'number'], icon: Grid3x3, route: '/g/sudoku', difficulty: 3, levels: ['easy', 'medium', 'hard', 'expert'], best: 'time', dailyType: 'sudoku',
    rules: ['Fill every empty cell with a number.', 'Each row, column and box must contain every number exactly once.', 'Use notes (pencil marks) to track candidates.', '4×4 uses 2×2 boxes, 6×6 uses 3×2 boxes, 9×9 uses 3×3 boxes.'] },
  { id: 'nonogram', name: 'Nonogram', blurb: 'Reveal a hidden picture using the number clues.', cats: ['logic'], icon: Shapes, route: '/g/nonogram', difficulty: 3, levels: ['5×5', '8×8', '10×10', '15×15'], best: 'time',
    rules: ['Numbers beside each row and above each column give the lengths of consecutive filled runs, in order.', 'Runs are separated by at least one empty cell.', 'Fill cells you know are part of a run; cross out cells you know are empty.', 'Every puzzle here can be solved by pure logic — no guessing.'] },
  { id: 'hanoi', name: 'Tower of Hanoi', blurb: 'Move the whole tower to another rod, one disk at a time.', cats: ['logic', 'strategy'], icon: Layers, route: '/g/hanoi', difficulty: 3, levels: ['3 disks', '4 disks', '5 disks', '6 disks', '7 disks', '8 disks'], best: 'moves',
    rules: ['Move one disk at a time.', 'Only the top disk of a rod can be moved.', 'Never place a larger disk on a smaller one.', 'Move the entire stack to the last rod in as few moves as possible.'] },
  { id: 'minesweeper', name: 'Minesweeper', blurb: 'Clear the field without touching a mine.', cats: ['logic'], icon: Bomb, route: '/g/minesweeper', difficulty: 3, levels: ['beginner', 'intermediate', 'expert'], best: 'time',
    rules: ['Reveal every safe square.', 'A number shows how many mines touch that square.', 'Flag squares you believe hold a mine.', 'Your first click is always safe.'] },
  { id: '2048', name: '2048', blurb: 'Slide and merge tiles to reach 2048.', cats: ['number', 'strategy'], icon: Hash, route: '/g/2048', difficulty: 2, levels: ['classic'], best: 'score',
    rules: ['Swipe or use arrow keys to slide all tiles.', 'Two tiles with the same number merge into one.', 'A new tile appears after every move.', 'Reach 2048 — then keep going if you like.'] },
  { id: 'lights-out', name: 'Lights Out', blurb: 'Switch off every light; each press toggles its neighbours.', cats: ['logic'], icon: Lightbulb, route: '/g/lights-out', difficulty: 3, levels: ['3×3', '4×4', '5×5', '6×6'], best: 'moves',
    rules: ['Pressing a cell toggles it and its four neighbours.', 'Turn every light off to win.', 'Every puzzle is solvable — the hint uses exact linear algebra.'] },
  { id: 'sliding', name: 'Sliding Puzzle', blurb: 'Slide the numbered tiles into order.', cats: ['spatial', 'logic'], icon: Move, route: '/g/sliding', difficulty: 2, levels: ['3×3', '4×4', '5×5'], best: 'time',
    rules: ['Slide a tile into the empty space.', 'Arrange the tiles in order 1…n with the gap at the bottom-right.', 'Every shuffle is guaranteed solvable.'] },
  { id: 'memory-match', name: 'Memory Match', blurb: 'Flip cards and find all the matching pairs.', cats: ['memory'], icon: Copy, route: '/g/memory-match', difficulty: 2, levels: ['small', 'medium', 'large', 'huge'], best: 'moves', dailyType: 'memory',
    rules: ['Flip two cards per turn.', 'If they match, they stay face up.', 'Otherwise they flip back — remember where they were.', 'Match every pair in as few moves as you can.'] },
  { id: 'sequence', name: 'Sequence Challenge', blurb: 'Find the rule and complete the pattern.', cats: ['logic', 'number'], icon: ListOrdered, route: '/g/sequence', difficulty: 3, levels: ['easy', 'medium', 'hard'], best: 'score', dailyType: 'logic',
    rules: ['Study the sequence and find the rule.', 'Choose the missing or next item.', 'Every answer comes with an explanation of the rule.'] },
  { id: 'neuroquest', name: 'NeuroQuest', blurb: 'The Brain Challenge: memory, logic, focus, patterns and dual-task rounds that adapt to you.', cats: ['memory', 'logic', 'number', 'spatial'], icon: Brain, route: '/g/neuroquest', difficulty: 4, levels: ['easy', 'normal', 'hard', 'expert'], best: 'score',
    rules: ['Pick a game: Memory Matrix, Number Logic, Focus Hunter, Pattern Master or Dual Task. Or take today’s Daily Brain Quest, which mixes all five.', 'Every puzzle is generated fresh and checked so it has exactly one right answer.', 'Difficulty adapts to how you actually play: two strong rounds make it a step harder, two weak rounds make it a step easier.', 'Wrong answers cost points, so guessing does not pay. Streaks only grow on fully correct rounds.', 'Timed mode adds a countdown and a speed bonus. Untimed mode never rushes you.', 'Pause hides the board. Leave at any time and continue later from the home screen.', 'Scores describe how you did in the game. They are not clinical measurements.'] },
  { id: 'river', name: 'River Crossing', blurb: 'Get everyone across without breaking the rules.', cats: ['logic', 'strategy'], icon: Waves, route: '/g/river', difficulty: 4, levels: ['wolf-goat-cabbage', 'missionaries', 'jealous-husbands', 'bridge-torch'], best: 'moves',
    rules: ['Load the boat and cross the river.', 'Some groups cannot be left together unattended.', 'Illegal crossings are refused with an explanation.', 'Hints are computed by an exact search of all moves.'] },
  { id: 'spatial', name: 'Spatial Reasoning', blurb: 'Rotate, mirror and complete shapes in your mind.', cats: ['spatial'], icon: Box, route: '/g/spatial', difficulty: 3, levels: ['easy', 'medium', 'hard'], best: 'score', dailyType: 'spatial',
    rules: ['Look at the shape or pattern.', 'Decide which option answers the question — a rotation, a mirror image or the missing piece.', 'Every answer comes with an explanation.'] },
]

export const gameById = (id: string) => GAMES.find((g) => g.id === id)
export const MASTERY_STEPS = [1, 5, 15, 40, 100]
/** Progress toward the next mastery tier, based on completed games. */
export function mastery(completed: number): { tier: number; pct: number; next: number | null } {
  let tier = 0
  while (tier < MASTERY_STEPS.length && completed >= MASTERY_STEPS[tier]) tier++
  if (tier >= MASTERY_STEPS.length) return { tier, pct: 100, next: null }
  const lo = tier === 0 ? 0 : MASTERY_STEPS[tier - 1]
  return { tier, pct: ((completed - lo) / (MASTERY_STEPS[tier] - lo)) * 100, next: MASTERY_STEPS[tier] }
}
