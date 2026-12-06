/**
 * Small, honest offline knowledge base for "explain X". It only answers what it really knows;
 * everything else returns null so the dialogue can say so (and offer an optional, consent-gated web lookup).
 */
interface Entry { keys: RegExp; title: string; text: string }

const E: Entry[] = [
  { keys: /\b(ai|artificial intelligence)\b/, title: 'Artificial intelligence', text: 'Artificial intelligence (AI) is software that performs tasks that normally need human judgement — recognising patterns, understanding language, planning or playing games. Most modern AI learns from examples (machine learning) instead of following only hand-written rules. In this app, the chess opponent is Stockfish, a classic search engine running on your device; my own understanding of your messages uses local rules, so everything works offline.' },
  { keys: /\b(machine learning|ml)\b/, title: 'Machine learning', text: 'Machine learning lets a program improve at a task by studying examples rather than being given every rule. It finds statistical patterns in data and uses them to make predictions on new data.' },
  { keys: /\b(neural network|neural net)\b/, title: 'Neural network', text: 'A neural network is a model made of many simple connected units arranged in layers. Each connection has a weight; training adjusts the weights so the network’s outputs get closer to the right answers.' },
  { keys: /\bstockfish\b/, title: 'Stockfish', text: 'Stockfish is one of the strongest open-source chess engines. It searches millions of positions per second, scoring each with an evaluation (now a small neural network). Here it runs in a Web Worker on your device, so there is no server involved.' },
  { keys: /\b(en passant)\b/, title: 'En passant', text: 'En passant ("in passing") lets a pawn capture an enemy pawn that has just advanced two squares from its start and landed beside it. You capture it as if it had moved only one square, but only on the very next move.' },
  { keys: /\bcastl(e|ing)\b/, title: 'Castling', text: 'Castling moves your king two squares toward a rook and places that rook on the other side of the king. It is allowed only if neither piece has moved, the squares between are empty, and the king is not in, passing through, or landing in check.' },
  { keys: /\b(fork)\b/, title: 'Fork', text: 'A fork is a single move that attacks two or more pieces at once, so the opponent cannot save them all. Knights are famous for forking a king and queen.' },
  { keys: /\b(pin|pinned)\b/, title: 'Pin', text: 'A pin is when a piece cannot (or should not) move because it would expose a more valuable piece behind it to capture. If the piece behind is the king, the pin is absolute and moving is illegal.' },
  { keys: /\b(skewer)\b/, title: 'Skewer', text: 'A skewer attacks a valuable piece so that, when it moves away, a less valuable piece behind it is captured. It is a pin in reverse.' },
  { keys: /\b(stalemate)\b/, title: 'Stalemate', text: 'Stalemate happens when the player to move has no legal move and is not in check. The game is a draw.' },
  { keys: /\b(sicilian)\b/, title: 'Sicilian Defence', text: 'The Sicilian Defence (1.e4 c5) is Black’s most popular reply to 1.e4. It fights for the centre asymmetrically and leads to sharp, unbalanced positions.' },
  { keys: /\b(sudoku)\b/, title: 'Sudoku', text: 'Sudoku is a logic puzzle: fill the grid so each row, column and box contains every digit exactly once. Every puzzle in this app has exactly one solution, and hints explain the logical step instead of guessing.' },
  { keys: /\b(pomodoro)\b/, title: 'Pomodoro technique', text: 'The Pomodoro technique alternates focused work (traditionally 25 minutes) with short breaks. It helps you start, stay focused and avoid burn-out.' },
  { keys: /\b(offline[- ]first|local[- ]first)\b/, title: 'Local-first', text: 'Local-first means the app works fully on your device: your notes, tasks and games are stored in the browser’s database (IndexedDB) and nothing is sent to a server. Online features are optional and only used when you allow them.' },
  { keys: /\b(indexeddb)\b/, title: 'IndexedDB', text: 'IndexedDB is a database built into your browser. This app keeps your data there, on your device, so it survives restarts and works without internet.' },
  { keys: /\b(pwa|progressive web app)\b/, title: 'PWA', text: 'A progressive web app can be installed like a normal app and works offline thanks to a service worker that caches its files.' },
  { keys: /\b(elo|rating)\b/, title: 'Elo rating', text: 'An Elo rating estimates playing strength. You gain points for beating stronger opponents and lose points for losing to weaker ones. Here it is calculated locally from your games.' },
]

import { MORE } from './knowledge2'

/** Specific entries (part 2) are checked before the broad ones so “how does gravity work” isn’t caught by a loose keyword. */
export function lookup(topic: string): { title: string; text: string; follow?: string[] } | null {
  const t = topic.toLowerCase().replace(/[’‘]/g, "'")
  for (const e of MORE) if (e.keys.test(t)) return { title: e.title, text: e.text, follow: e.follow }
  for (const e of E) if (e.keys.test(t)) return { title: e.title, text: e.text }
  return null
}
export const KNOWN_TOPICS = [...MORE, ...E].map((e) => e.title)
