import { describe, it, expect } from 'vitest'
import { recognize, type IntentName, type RecognizeContext } from './intents'
import { resolveWhen } from './dates'

const now = new Date(2026, 11, 6, 15, 30)
const r = (s: string, ctx?: RecognizeContext) => recognize(s, now, ctx)
const intent = (s: string, ctx?: RecognizeContext): IntentName => r(s, ctx).intent

describe('intent recognition: many phrasings of the same request', () => {
  it('create reminder', () => {
    for (const s of ['Remind me to buy a spoon tomorrow at 10 AM', 'hey, remind me to call my friend tomorrow evening', 'Set a reminder to pay rent on friday at 9 am', "Don't let me forget to water the plants", 'remnd me to buy milk tommorow at 8 am', 'please remind me about the meeting in 30 minutes'])
      expect(intent(s), s).toBe('create_reminder')
    const x = r('Remind me to buy a spoon tomorrow at 10 AM').entities
    expect(x.title).toBe('Buy a spoon'); expect(resolveWhen(x.when!, now).at).toEqual(new Date(2026, 11, 7, 10, 0))
    expect(r('hey, remind me to call my friend tomorrow evening').entities.title).toBe('Call my friend')
    expect(resolveWhen(r('hey, remind me to call my friend tomorrow evening').entities.when!, now).missing).toBe('time')    // must ask, not guess
    expect(r('remind me').entities.title).toBeUndefined()
  })
  it('notes, tasks and completing tasks', () => {
    expect(intent('Create a note about my project.')).toBe('create_note'); expect(r('Create a note about my project.').entities.title).toBe('My project')
    for (const s of ['write a note: call the dentist', 'jot down buy flowers', 'make a new note']) expect(intent(s), s).toBe('create_note')
    expect(intent('add a task to review the budget')).toBe('create_task'); expect(r('add a task to review the budget').entities.title).toBe('Review the budget')
    expect(r('add buy groceries to my tasks').entities.title).toBe('Buy groceries'); expect(r('I need to renew my passport').entities.title).toBe('Renew my passport')
    expect(intent('mark buy groceries as done')).toBe('complete_task'); expect(r('mark buy groceries as done').entities.query).toBe('buy groceries')
    expect(r('I finished that task').entities.ref).toBe('task'); expect(intent('complete the budget task')).toBe('complete_task')
    for (const s of ['Show my pending tasks', 'what are my tasks', 'list my to-dos', 'what do I have to do today?', "what's on my list"]) expect(intent(s), s).toBe('list_tasks')
    expect(r("show today's tasks").entities.filter).toBe('today')
  })
  it('games and pages (navigation)', () => {
    for (const s of ['Open Sudoku', 'show sudoku', 'let us play sudoku', 'start a sudkou game', 'sudoku']) expect(intent(s), s).toBe('start_game')
    expect(r('open sudoku').entities.game).toBe('sudoku'); expect(r('play minesweeper').entities.game).toBe('minesweeper'); expect(r('start 2048').entities.game).toBe('2048'); expect(r('play tower of hanoi').entities.game).toBe('hanoi')
    expect(intent('switch to nonogram')).toBe('switch_game'); expect(intent('resume sudoku')).toBe('resume_game')
    expect(r('Open my notes').entities.page).toBe('/notes'); expect(r("Take me to today's tasks").entities.page).toBe('/tasks'); expect(r('Open my settings').entities.page).toBe('/settings')
    expect(r('Go to my chess history').entities.page).toBe('/games'); expect(r('show the calendar').entities.page).toBe('/calendar'); expect(r('go home').entities.page).toBe('/')
    expect(intent('Switch to dark mode')).toBe('change_theme'); expect(r('Switch to dark mode').entities.theme).toBe('dark'); expect(r('turn on light theme').entities.theme).toBe('light')
  })
  it('focus sessions with durations', () => {
    expect(intent('Start a 25-minute focus session')).toBe('start_focus'); expect(r('Start a 25-minute focus session').entities.minutes).toBe(25)
    expect(r('focus for 45 minutes').entities.minutes).toBe(45); expect(r('start a 1 hour focus session').entities.minutes).toBe(60); expect(r('start focus').entities.minutes).toBeUndefined()
    expect(intent('stop my focus session')).toBe('stop_focus')
  })
  it('chess: starting, colours, difficulty', () => {
    for (const s of ["Let's play chess with you", 'lets play chess', 'I want to play chess', 'start a chess match', 'can we play chess?', 'play chess']) expect(intent(s), s).toBe('start_chess')
    expect(r("Let's play chess. You play Black.").entities.color).toBe('w')                  // AI is Black → the player is White
    expect(r("let's play chess, I'll play black").entities.color).toBe('b'); expect(r('play chess on hard').entities.level).toBe(6); expect(r('chess at level 3').entities.level).toBe(3)
    expect(intent('You play Black', { activeGame: 'chess' })).toBe('chess_color'); expect(r('You play Black', { activeGame: 'chess' }).entities.color).toBe('w')
    expect(r('Play harder', { activeGame: 'chess' })).toMatchObject({ intent: 'chess_difficulty', entities: expect.objectContaining({ levelDelta: 1 }) })
    expect(r('make it much easier', { activeGame: 'chess' }).entities.levelDelta).toBe(-2); expect(r('set the difficulty to expert', { activeGame: 'chess' }).entities.level).toBe(6)
  })
  it('chess: in-game conversation', () => {
    const c = { activeGame: 'chess' }
    expect(r('e4', c)).toMatchObject({ intent: 'chess_move', entities: expect.objectContaining({ move: 'e4' }) }); expect(r('Nf3', c).entities.move).toBe('Nf3'); expect(r('play e5', c).entities.move).toBe('e5')
    expect(r('e2e4').entities.move).toBe('e2e4'); expect(r('e2-e4', c).entities.move).toBe('e2e4'); expect(r('O-O', c).entities.move).toBe('O-O'); expect(r('exd5', c).entities.move).toBe('exd5')
    expect(intent('Why did you move there?', c)).toBe('chess_why'); expect(intent('Give me a hint.', c)).toBe('hint'); expect(intent('Undo my last move.', c)).toBe('undo'); expect(intent("Let's restart.", c)).toBe('restart')
    expect(intent('Show me the board analysis.', c)).toBe('chess_analyse'); expect(intent('I resign', c)).toBe('chess_resign'); expect(intent('what does the board look like', c)).toBe('chess_status')
    expect(intent('e4')).not.toBe('chess_move')                                               // outside a chess game a bare "e4" is not assumed to be a move
  })
  it('progress, search, explanations and conversation control', () => {
    expect(r('how am I doing this week').entities.period).toBe('week'); expect(intent('Show my progress')).toBe('check_progress')
    expect(intent('Explain artificial intelligence.')).toBe('explain'); expect(r('Explain artificial intelligence.').entities.topic).toBe('artificial intelligence'); expect(r('what is a fork in chess').entities.topic).toBe('fork in chess')
    expect(intent('search the internet for the latest chess news')).toBe('web_search'); expect(r('what is the latest news').intent).toBe('web_search')
    expect(intent('find my notes about the project')).toBe('search_notes'); expect(r('find my notes about the project').entities.query).toBe('the project')
    expect(intent('new conversation')).toBe('new_conversation'); expect(intent('clear my chat history')).toBe('clear_history'); expect(intent('show my workflows')).toBe('list_workflows')
    expect(intent('hello')).toBe('greeting'); expect(intent('thanks!')).toBe('thanks'); expect(intent('what can you do')).toBe('help'); expect(intent('yes please')).toBe('yes'); expect(intent('no')).toBe('no')
    expect(intent('qwerty zxcv asdf')).toBe('unknown')
  })
  it('destructive requests are recognised distinctly so they can be confirmed', () => {
    expect(intent('Delete all my notes.')).toBe('delete_notes'); expect(intent('erase every note')).toBe('delete_notes'); expect(intent('delete the note about groceries')).toBe('delete_note')
    expect(r('delete the note about groceries').entities.query).toBe('groceries')
  })
  it('alarms and events', () => {
    expect(intent('set an alarm for 7 am')).toBe('set_alarm'); expect(intent('wake me up at 6:30 am')).toBe('set_alarm')
    expect(intent('schedule a dentist appointment on friday at 3 pm')).toBe('create_event'); expect(r('schedule a dentist appointment on friday at 3 pm').entities.title).toBe('Dentist appointment')
  })
})
