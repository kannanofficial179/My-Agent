/** What Bobo says while it works through a chess move. Shown one after another, so a quick calculation still reads as thinking. */
export const THINKING = [
  'Reading the board', 'Planning next moves', 'Analysing the position', 'Checking possibilities', 'Looking for tactics',
  'Checking for threats', 'Making sure my pieces are safe', 'Weighing candidate moves', 'Considering captures', 'Looking at checks and forcing moves',
  'Thinking about king safety', 'Comparing pawn structure', 'Looking several moves ahead', 'Searching deeper lines', 'Testing the opponent’s best replies',
  'Judging piece activity', 'Checking the endgame outlook', 'Picking the strongest move', 'Double-checking the move is legal', 'Getting ready to move',
] as const

/** The shortest a move takes, so people can follow it. Fast skips the pause. */
export const MIN_THINK_MS = { fast: 0, normal: 4000, slow: 7000 } as const
