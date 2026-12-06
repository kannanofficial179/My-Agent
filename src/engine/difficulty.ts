/**
 * Difficulty is expressed with Stockfish's own strength controls (Skill Level,
 * UCI_LimitStrength/UCI_Elo) plus a search budget. The "nominal" rating is only a
 * rough label used for local Elo bookkeeping — it is NOT a calibrated human Elo.
 */
export interface Level {
  id: number
  name: string
  blurb: string
  skill?: number            // 0..20
  limitElo?: number         // UCI_Elo (engine clamps to its supported range)
  depth: number
  movetime: number          // default thinking time in ms
  nominal: number           // local rating bookkeeping only
}

export const LEVELS: Level[] = [
  { id: 1, name: 'Beginner', blurb: 'Learns the basic moves and often overlooks tactics.', skill: 0, depth: 1, movetime: 120, nominal: 600 },
  { id: 2, name: 'Easy', blurb: 'Makes occasional mistakes.', skill: 3, depth: 2, movetime: 200, nominal: 900 },
  { id: 3, name: 'Casual', blurb: 'Understands basic tactics.', skill: 7, depth: 4, movetime: 350, nominal: 1200 },
  { id: 4, name: 'Intermediate', blurb: 'Recognises common combinations.', limitElo: 1500, depth: 8, movetime: 600, nominal: 1500 },
  { id: 5, name: 'Advanced', blurb: 'Plans strategically.', limitElo: 1900, depth: 10, movetime: 900, nominal: 1900 },
  { id: 6, name: 'Expert', blurb: 'Strong tactical and positional play.', limitElo: 2300, depth: 12, movetime: 1200, nominal: 2300 },
  { id: 7, name: 'Master', blurb: 'Highly challenging.', limitElo: 2800, depth: 16, movetime: 1800, nominal: 2700 },
  { id: 8, name: 'Grandmaster', blurb: 'Full-strength Stockfish (lite network).', depth: 40, movetime: 2500, nominal: 3000 },
]

export type PersonalityId = 'coach' | 'attacker' | 'defender' | 'tactician' | 'positional' | 'random'

export interface Personality {
  id: PersonalityId
  name: string
  blurb: string
}

export const PERSONALITIES: Personality[] = [
  { id: 'coach', name: 'Friendly Coach', blurb: 'Plays the engine’s honest best move for its level.' },
  { id: 'attacker', name: 'Aggressive Attacker', blurb: 'Prefers captures, checks and pressure near your king.' },
  { id: 'defender', name: 'Defensive Strategist', blurb: 'Prefers solid, safe moves and trades when ahead.' },
  { id: 'tactician', name: 'Tactical Genius', blurb: 'Hunts for forcing lines: checks, captures, threats.' },
  { id: 'positional', name: 'Positional Master', blurb: 'Prefers quiet, structure-building moves and the centre.' },
  { id: 'random', name: 'Random Challenger', blurb: 'Picks varied, sound moves — hard to predict.' },
]

export function levelById(id: number): Level {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[3]
}
