/** Edit distance (Damerau-lite): counts substitutions, insertions, deletions and adjacent swaps. */
export function distance(a: string, b: string): number {
  if (a === b) return 0
  const m = a.length, n = b.length
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)])
  for (let j = 0; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[m][n]
}

/** Words the assistant understands. Misspellings of these (and only these) are repaired. */
export const VOCAB = [
  'remind', 'reminder', 'reminders', 'tomorrow', 'tonight', 'today', 'morning', 'afternoon', 'evening', 'yesterday', 'note', 'notes', 'task', 'tasks', 'todo', 'chess', 'sudoku', 'minesweeper', 'nonogram', 'picross',
  'hanoi', 'memory', 'sliding', 'puzzle', 'puzzles', 'game', 'games', 'open', 'show', 'start', 'begin', 'play', 'launch', 'focus', 'minutes', 'minute', 'hour', 'hours', 'delete', 'remove', 'clear', 'erase',
  'progress', 'settings', 'theme', 'dark', 'light', 'difficulty', 'harder', 'easier', 'hint', 'undo', 'restart', 'resign', 'analysis', 'analyse', 'analyze', 'explain', 'schedule', 'calendar', 'event', 'alarm',
  'every', 'weekly', 'daily', 'create', 'add', 'make', 'complete', 'finish', 'finished', 'done', 'pending', 'search', 'find', 'internet', 'latest', 'news', 'black', 'white', 'beginner', 'intermediate', 'advanced',
  'expert', 'master', 'grandmaster', 'hobbay', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'please', 'workflow', 'workflows', 'reschedule', 'deadline', 'routine', 'progress', 'summary', 'review', 'congratulate', 'automation', 'stop', 'pause', 'resume', 'cancel',
  'switch', 'navigate', 'history', 'lessons', 'openings', 'coach', 'summary', 'report', 'artificial', 'intelligence', 'machine', 'learning', 'again', 'move', 'board', 'position', 'about', 'writing', 'remember',
]
const SKIP = new Set(['your', 'yours', 'name', 'names', 'joke', 'jokes', 'bored', 'hello', 'thanks', 'thank', 'time', 'date', 'hi', 'hey', 'the', 'and', 'for', 'you', 'can', 'tom', 'mine', 'mind', 'main', 'plan', 'play', 'plays', 'lets', "let's", 'move', 'moves', 'note', 'nose', 'node', 'make', 'made', 'take', 'time', 'times', 'mark', 'marks', 'write', 'wrote', 'wake', 'woke', 'wait', 'what', 'when', 'that', 'this', 'with', 'have', 'here', 'there', 'call', 'calls', 'called', 'buy', 'milk', 'meet', 'meeting', 'water', 'plants', 'friend', 'rent', 'pay', 'spoon', 'groceries', 'review', 'budget', 'project', 'dentist', 'passport', 'renew', 'flowers', 'work', 'read', 'send', 'email', 'bring', 'clean', 'book', 'books', 'check', 'next', 'last', 'week', 'month', 'year', 'later', 'soon', 'night', 'noon', 'time', 'late', 'early', 'hour', 'hours', 'plan', 'plans', 'planning', 'practise', 'practice', 'train', 'training', 'study', 'learn', 'finish', 'finished', 'start', 'started', 'game', 'games', 'talk', 'walk', 'more', 'love', 'same', 'came', 'fine', 'park', 'lake', 'cake', 'bake', 'right', 'fight', 'sight', 'step', 'shop', 'snow', 'slow', 'flow', 'mode', 'mask', 'tool', 'moon', 'home', 'very'])

/** Repair obvious typos ("remnd", "tommorow", "sudkou") without touching words that are already fine. */
export function correctWord(w: string): string {
  if (w.length < 4 || /\d/.test(w) || VOCAB.includes(w) || SKIP.has(w)) return w
  const maxD = w.length >= 8 ? 2 : 1
  let best = w, bestD = maxD + 1
  for (const v of VOCAB) {
    if (Math.abs(v.length - w.length) > maxD) continue
    const dd = distance(w, v)
    if (dd < bestD || (dd === bestD && v.length === w.length)) { best = v; bestD = dd }
  }
  return bestD <= maxD ? best : w
}

export function correctText(text: string): string {
  return text.replace(/[A-Za-z']+/g, (w) => { const c = correctWord(w.toLowerCase()); return c === w.toLowerCase() ? w : c })
}
