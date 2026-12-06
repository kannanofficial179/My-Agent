import { z } from 'zod'
import { GAMES, gameById, mastery } from '@/games/registry'
import { bestText } from '@/games/format'
import { getSave, getStats, listStats } from '@/db/games'
import { getActiveGame, listGames } from '@/db/db'
import { previewFor } from '@/pa/previews'
import { useApp } from '@/store/app'
import { fmtTime } from '@/games/shared/finish'
import { getChessBridge, getSudokuBridge, setGameRequest, waitForSudoku } from '../bridges'
import { currentPath, go } from '../nav'
import { LEVELS as SUDOKU_LEVELS, findHint, SPECS, mistakesVs, conflicts, type Level as SLevel } from '@/games/sudoku/logic'
import { defineAction, fail, ok } from './types'
import { startChessMatch } from './chess'

const gameId = z.string().refine((g) => !!gameById(g), 'Unknown game')
const nameOf = (id: string) => gameById(id)?.name ?? id

export const openGame = defineAction({
  name: 'openGame', group: 'games', risk: 'low', description: 'Open a game screen (it loads that game’s saved session if one exists).',
  schema: z.object({ game: gameId }),
  async run(p) {
    const g = gameById(p.game)!
    const opened = await go(g.route)
    return opened ? ok(`Opening ${g.name}.`, { data: { path: currentPath() }, card: { kind: 'game', title: g.name, link: g.route, tone: 'ok' } }) : fail(`I couldn't open ${g.name}.`)
  },
  verify: (p) => currentPath() === gameById(p.game)!.route.split('?')[0],
})

export const switchGame = defineAction({
  name: 'switchGame', group: 'games', risk: 'low', description: 'Switch to another game (the current one is autosaved when you leave it).',
  schema: z.object({ game: gameId }),
  async run(p) { const r = await openGame.run(p); return r.ok ? ok(`Switched to ${nameOf(p.game)}. Your previous game was saved automatically.`, r) : r },
  verify: (p) => currentPath() === gameById(p.game)!.route.split('?')[0],
})

export const startGame = defineAction({
  name: 'startGame', group: 'games', risk: 'low', description: 'Start a game — a fresh puzzle/board where the game supports it (Sudoku, chess), otherwise open it.',
  schema: z.object({ game: gameId, level: z.string().optional(), size: z.number().int().optional(), fresh: z.boolean().default(true) }),
  async run(p) {
    if (p.game === 'chess') return startChessMatch.run({ color: 'w', level: p.level && /^\d$/.test(p.level) ? +p.level : undefined })
    if (p.game === 'sudoku' && p.fresh) {
      const level = p.level && (SUDOKU_LEVELS as string[]).includes(p.level) ? p.level : undefined
      const live = getSudokuBridge()
      if (live) { live.newPuzzle(([4, 6, 9].includes(p.size ?? 0) ? p.size : live.getState().n) as 4 | 6 | 9, (level ?? live.getState().level) as SLevel); return ok(`Here's a fresh ${level ?? 'new'} Sudoku. Good luck!`, { data: { game: 'sudoku' } }) }
      setGameRequest({ gameId: 'sudoku', level, size: p.size, fresh: true })
    }
    const g = gameById(p.game)!
    const opened = await go(g.route)
    if (!opened) return fail(`I couldn't open ${g.name}.`)
    return ok(p.game === 'sudoku' ? `Here's a fresh ${p.level ?? ''} Sudoku. Good luck!`.replace('  ', ' ') : `${g.name} is open — enjoy!`, { data: { game: p.game }, card: { kind: 'game', title: g.name, link: g.route, tone: 'ok' } })
  },
  verify: (p) => currentPath() === gameById(p.game)!.route.split('?')[0],
})

export const resumeGame = defineAction({
  name: 'resumeGame', group: 'games', risk: 'low', description: 'Continue an unfinished game exactly where it was left.',
  schema: z.object({ game: gameId }),
  async run(p) {
    const g = gameById(p.game)!
    const has = p.game === 'chess' ? !!(await getActiveGame()) : !!(await getSave(p.game).then((s) => s && s.status === 'active'))
    if (!has) return fail(`You have no unfinished ${g.name} session. Say “start ${g.name}” for a new one.`)
    const opened = p.game === 'chess' ? await go('/play') : await go(g.route)
    return opened ? ok(`Continuing your ${g.name} session.`, { card: { kind: 'game', title: `Resume ${g.name}`, link: g.route, tone: 'ok' } }) : fail(`I couldn't open ${g.name}.`)
  },
})

export const pauseGame = defineAction({
  name: 'pauseGame', group: 'games', risk: 'low', description: 'Pause: chess pauses its clock; other games autosave when you leave them.',
  schema: z.object({ game: gameId.optional() }),
  async run(p) {
    const b = getChessBridge()
    if ((p.game === 'chess' || (!p.game && b)) && b) { b.togglePause(); return ok('Chess is paused. Tell me to resume when you are ready.') }
    if (p.game === 'chess') return fail('There is no chess game on screen to pause.')
    await go('/')
    return ok('Your game was saved automatically and I took you Home. Say “resume” to continue it.')
  },
})

async function describeSave(id: string): Promise<string | null> {
  const s = await getSave(id); if (!s || s.status !== 'active') return null
  return previewFor({ id, state: s.state })?.line ?? 'In progress'
}
export const getGameStatus = defineAction({
  name: 'getGameStatus', group: 'games', risk: 'low', description: 'Is there an unfinished session, and where did you leave it?',
  schema: z.object({ game: gameId }),
  async run(p) {
    if (p.game === 'chess') {
      const g = await getActiveGame()
      return g && g.mode === 'ai' ? ok(`You have an unfinished chess game (${Math.ceil(g.sans.length / 2)} moves, ${g.fen.split(' ')[1] === 'w' ? 'White' : 'Black'} to move).`, { data: { active: true } }) : ok('You have no unfinished chess game.', { data: { active: false } })
    }
    const line = await describeSave(p.game)
    return line ? ok(`${nameOf(p.game)}: unfinished session — ${line}.`, { data: { active: true } }) : ok(`${nameOf(p.game)}: no unfinished session.`, { data: { active: false } })
  },
})

export const getGameProgress = defineAction({
  name: 'getGameProgress', group: 'games', risk: 'low', description: 'Best scores, completed games and mastery for one or all games.',
  schema: z.object({ game: gameId.optional() }),
  async run(p) {
    const rating = useApp.getState().profile?.rating
    const list = p.game ? [gameById(p.game)!] : GAMES
    const stats = new Map((await listStats()).map((s) => [s.gameId, s]))
    const chessDone = (await listGames()).filter((g) => g.status === 'finished').length
    const lines = list.map((g) => { const s = stats.get(g.id); const done = g.id === 'chess' ? chessDone : s?.completed ?? 0; return `${g.name}: ${done} completed · best ${bestText(g, s, rating)} · mastery ${mastery(done).tier}/5` })
    return ok(p.game ? lines[0] : `Here is your progress across ${list.length} games.`, { data: { lines }, card: { kind: 'progress', title: p.game ? nameOf(p.game) : 'Games', lines: lines.slice(0, 12), link: '/progress' } })
  },
})

// ---------- Sudoku ----------
const sLevel = z.enum(['easy', 'medium', 'hard', 'expert'])
export const openSudoku = defineAction({
  name: 'openSudoku', group: 'sudoku', risk: 'low', description: 'Open Sudoku.',
  schema: z.object({}),
  async run() { return openGame.run({ game: 'sudoku' }) },
  verify: () => currentPath() === '/g/sudoku',
})
export const generatePuzzle = defineAction({
  name: 'generatePuzzle', group: 'sudoku', risk: 'normal', description: 'Generate a fresh Sudoku (replaces the current board).',
  schema: z.object({ level: sLevel.optional(), size: z.union([z.literal(4), z.literal(6), z.literal(9)]).optional() }),
  async run(p) { return startGame.run({ game: 'sudoku', level: p.level, size: p.size, fresh: true }) },
})
export const setPuzzleDifficulty = defineAction({
  name: 'setPuzzleDifficulty', group: 'sudoku', risk: 'normal', description: 'Set the default difficulty for new Sudoku/quiz puzzles.',
  schema: z.object({ level: z.enum(['easy', 'medium', 'hard']) }),
  async run(p) { await useApp.getState().patchSettings({ gameDifficulty: p.level }); return ok(`New puzzles will use ${p.level} difficulty. (Your current board is unchanged.)`, { data: { level: p.level } }) },
  verify: (p) => useApp.getState().settings.gameDifficulty === p.level,
})
export const checkPuzzle = defineAction({
  name: 'checkPuzzle', group: 'sudoku', risk: 'low', description: 'Check the current Sudoku for mistakes and progress.',
  schema: z.object({}),
  async run() {
    const live = getSudokuBridge()?.getState()
    const saved = live ? null : (await getSave('sudoku'))?.state as { n: 4 | 6 | 9; puzzle: number[]; solution: number[]; grid: number[]; done: boolean } | undefined
    const s = live ?? saved
    if (!s) return fail('You have no Sudoku in progress.')
    const spec = SPECS[s.n]
    const wrong = mistakesVs(s.grid, s.solution); const dup = conflicts(spec, s.grid)
    const empty = s.grid.filter((v) => !v).length
    if (s.done || (empty === 0 && !wrong.length)) return ok('This Sudoku is solved! 🎉', { data: { solved: true } })
    return ok(wrong.length ? `You have ${wrong.length} wrong number${wrong.length === 1 ? '' : 's'}${dup.size ? ` (${dup.size} cells clash)` : ''} and ${empty} cells left.` : `No mistakes so far — ${empty} cells left. Keep going!`, { data: { mistakes: wrong.length, empty, solved: false } })
  },
})
export const requestPuzzleHint = defineAction({
  name: 'requestPuzzleHint', group: 'sudoku', risk: 'low', description: 'Fill in the next logical Sudoku step and explain it.',
  schema: z.object({}),
  async run() {
    let b = getSudokuBridge()
    if (!b) { if (!(await getSave('sudoku'))) return fail('You have no Sudoku in progress.'); await go('/g/sudoku'); b = await waitForSudoku(5000) }
    if (!b) return fail('I could not reach the Sudoku board.')
    const st = b.getState(); if (st.done) return fail('This Sudoku is already solved.')
    const h = b.hint()
    void findHint
    return h ? ok(`Hint: ${h.explanation}`, { data: { idx: h.idx, value: h.value } }) : fail('I could not find a next step.')
  },
})

export const GAME_ACTIONS = [openGame, switchGame, startGame, resumeGame, pauseGame, getGameStatus, getGameProgress, openSudoku, generatePuzzle, setPuzzleDifficulty, checkPuzzle, requestPuzzleHint]
void getStats; void fmtTime
