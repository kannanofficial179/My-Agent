export type Step =
  | { type: 'text'; title: string; body: string }
  | { type: 'board'; fen: string; caption: string; arrows?: [string, string][]; marks?: string[] }
  | { type: 'quiz'; fen: string; prompt: string; answers: string[]; accept?: 'check'; demo?: boolean; explanation: string; hint?: string }
  | { type: 'mc'; question: string; options: string[]; correct: number; explanation: string }

export interface Lesson {
  id: string
  title: string
  level: 'Beginner' | 'Intermediate' | 'Advanced'
  minutes: number
  summary: string
  steps: Step[]
}

import { Chess } from 'chess.js'

function fenAfter(sans: string): string {
  const c = new Chess()
  for (const m of sans.split(' ')) c.move(m)
  return c.fen()
}
/** Légal's mate, one move before the mate. */
const LEGAL_FEN = fenAfter('e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7')

export const LESSONS: Lesson[] = [
  {
    id: 'pieces', title: 'The board and the pieces', level: 'Beginner', minutes: 6,
    summary: 'How every piece moves, captures and what it is worth.',
    steps: [
      { type: 'text', title: 'The goal', body: 'Chess is played on 64 squares. Each side has 16 pieces. The goal is to checkmate the opponent’s king: attack it so that it cannot escape, block or capture the attacker.' },
      { type: 'board', fen: '8/8/8/3R4/8/8/8/4K2k w - - 0 1', caption: 'The rook moves any distance in a straight line — along ranks and files. It cannot jump over pieces.', arrows: [['d5', 'd8'], ['d5', 'a5'], ['d5', 'h5'], ['d5', 'd1']] },
      { type: 'board', fen: '8/8/8/3B4/8/8/8/4K2k w - - 0 1', caption: 'The bishop moves diagonally and stays on one colour of square for the whole game.', arrows: [['d5', 'a8'], ['d5', 'h1'], ['d5', 'g8'], ['d5', 'a2']] },
      { type: 'board', fen: '8/8/8/3N4/8/8/8/4K2k w - - 0 1', caption: 'The knight jumps in an “L” (two squares one way, one the other). It is the only piece that can jump over others.', arrows: [['d5', 'b6'], ['d5', 'c7'], ['d5', 'e7'], ['d5', 'f6'], ['d5', 'f4'], ['d5', 'e3'], ['d5', 'c3'], ['d5', 'b4']] },
      { type: 'board', fen: '8/8/8/3Q4/8/8/8/4K2k w - - 0 1', caption: 'The queen combines rook and bishop: the most powerful piece.', arrows: [['d5', 'd8'], ['d5', 'h5'], ['d5', 'a8'], ['d5', 'h1']] },
      { type: 'mc', question: 'Roughly how much is each piece worth (in pawns)?', options: ['Knight 1, Bishop 2, Rook 3, Queen 4', 'Knight 3, Bishop 3, Rook 5, Queen 9', 'Knight 5, Bishop 5, Rook 9, Queen 12'], correct: 1, explanation: 'Pawn = 1, knight ≈ bishop ≈ 3, rook = 5, queen = 9. The king cannot be traded, so it has no value.' },
      { type: 'quiz', fen: '4k3/8/8/8/8/8/1Q6/4K3 w - - 0 1', prompt: 'Find any queen move that gives check to the black king.', answers: [], accept: 'check', explanation: 'A check is a move that attacks the enemy king. Qe2+, Qb5+, Qb8+, Qe5+ and Qh8+ all work here.', hint: 'Put the queen on the e-file, or on a line that reaches e8.' },
    ],
  },
  {
    id: 'checkmate', title: 'Check, checkmate and stalemate', level: 'Beginner', minutes: 6,
    summary: 'Recognise the three ways a king situation ends the game.',
    steps: [
      { type: 'text', title: 'Check', body: 'A king is in check when it is attacked. You must respond immediately: move the king, block the attack, or capture the attacking piece. If none is possible, it is checkmate and the game is over.' },
      { type: 'quiz', fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', prompt: 'Deliver checkmate in one move.', answers: ['a1a8'], explanation: 'Ra8# is the classic back-rank mate: the black king’s own pawns block its escape squares.', hint: 'The king is boxed in by its own pawns. Which file can your rook use?' },
      { type: 'text', title: 'Stalemate', body: 'If the side to move is NOT in check but has no legal move, the game is a draw by stalemate. When you are winning, always make sure your opponent still has a legal move!' },
      { type: 'mc', question: 'Black king on h8, white queen on f7, white king on g6 — Black to move. What is it?', options: ['Checkmate', 'Stalemate', 'Black just plays on'], correct: 1, explanation: 'The king on h8 has no safe square (g8, g7, h7 are covered) and is not in check — a stalemate draw. Winning positions are often thrown away this way.' },
      { type: 'quiz', fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1', prompt: 'White to move and mate in one. Be careful not to stalemate!', answers: ['g6g7'], explanation: 'Qg7# is protected by the king. Many other queen moves would stalemate the black king.', hint: 'Check the king’s neighbouring squares.' },
    ],
  },
  {
    id: 'special', title: 'Special moves', level: 'Beginner', minutes: 7,
    summary: 'Castling, en passant and pawn promotion.',
    steps: [
      { type: 'text', title: 'Castling', body: 'Once per game you can move the king two squares toward a rook and place that rook next to it. Conditions: neither piece has moved, no pieces between them, the king is not in check and does not pass through or land on an attacked square.' },
      { type: 'quiz', fen: 'r3k2r/pppq1ppp/2n2n2/3pp3/3PP3/2N2N2/PPPQ1PPP/R3K2R w KQkq - 0 1', prompt: 'Castle kingside (king to g1).', answers: ['e1g1'], demo: true, explanation: 'O-O: the king travels two squares, the rook jumps to f1. It tucks the king away and activates the rook.' },
      { type: 'quiz', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', prompt: 'Capture the pawn en passant.', answers: ['e5d6'], demo: true, explanation: 'When a pawn advances two squares and lands beside an enemy pawn, that pawn may capture it as if it had moved only one square — but only on the very next move.' },
      { type: 'quiz', fen: '8/P6k/8/8/8/8/8/K7 w - - 0 1', prompt: 'Promote the pawn to a queen.', answers: ['a7a8q'], demo: true, explanation: 'A pawn reaching the last rank must become a queen, rook, bishop or knight. A queen is almost always best (watch out for stalemate!).' },
    ],
  },
  {
    id: 'opening-principles', title: 'Opening principles', level: 'Beginner', minutes: 6,
    summary: 'Centre, development, king safety — the compass for the first ten moves.',
    steps: [
      { type: 'text', title: 'Three golden rules', body: '1. Control the centre (e4, d4, e5, d5).\n2. Develop your knights and bishops quickly.\n3. Castle early to protect the king and connect the rooks.\nAvoid moving the same piece twice or bringing the queen out early.' },
      { type: 'board', fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2', caption: 'After 1.e4 e5 2.Nf3: White has claimed the centre and developed a knight with a threat on e5.', arrows: [['f3', 'e5']] },
      { type: 'quiz', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', prompt: 'Develop a bishop toward the kingside, eyeing the f7 square.', answers: ['f1c4', 'f1b5'], explanation: 'Bc4 (Italian Game) and Bb5 (Ruy Lopez) both develop with a purpose. Next steps: castle and challenge the centre.' },
      { type: 'mc', question: 'Which is the worst way to start?', options: ['1.e4 followed by developing knights', '1.e4 and then moving the queen out on move 2', '1.d4 and Nf3'], correct: 1, explanation: 'An early queen can be chased by knights and bishops, so you lose time. Develop minor pieces first.' },
    ],
  },
  {
    id: 'basic-mates', title: 'Basic checkmates', level: 'Beginner', minutes: 8,
    summary: 'Back-rank, queen-and-king and the ladder mate.',
    steps: [
      { type: 'text', title: 'Why learn mating patterns?', body: 'Recognising a pattern turns a long calculation into a one-second decision. Start with these building blocks.' },
      { type: 'quiz', fen: '1k6/8/1K6/8/8/8/8/7R w - - 0 1', prompt: 'Mate in one using the rook (the “box” pattern).', answers: ['h1h8'], explanation: 'The kings face each other with the white king supporting the rook’s attack on the back rank.' },
      { type: 'quiz', fen: '6k1/6pp/8/8/8/8/5PPP/3R2K1 w - - 0 1', prompt: 'Mate in one on the back rank.', answers: ['d1d8'], explanation: 'Back-rank mate again: g7 and h7 pawns trap the king. Always give your king “luft” (a flight square) with h3 or h6.' },
      { type: 'quiz', fen: '7k/8/5K2/8/8/8/8/6Q1 w - - 0 1', prompt: 'Queen and king vs king: deliver mate in one.', answers: ['g1g7'], explanation: 'Qg7# — the queen is protected by the king and covers every flight square.' },
    ],
  },
  {
    id: 'forks', title: 'Tactics: forks', level: 'Intermediate', minutes: 7,
    summary: 'One piece attacking two targets at once.',
    steps: [
      { type: 'text', title: 'The fork', body: 'A fork is a single move that attacks two (or more) enemy pieces at once. The opponent can only save one. Knights are the champion forkers because they attack in an unusual pattern, but queens, pawns and even kings can fork too.' },
      { type: 'quiz', fen: 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', prompt: 'Find the knight fork of king and rook.', answers: ['b5c7'], explanation: 'Nc7+ attacks the king on e8 and the rook on a8. After the king moves, Nxa8 wins the rook.', hint: 'Which square attacks both e8 and a8?' },
      { type: 'quiz', fen: '4k3/8/8/4n3/8/8/1R6/4K3 b - - 0 1', prompt: 'Black to move: find the knight move that forks the king and the rook.', answers: ['e5d3'], explanation: 'Nd3+ attacks the king on e1 and the rook on b2 at the same time. After the king moves, ...Nxb2 wins the rook.', hint: 'Which square attacks both e1 and b2?' },
      { type: 'text', title: 'How to look for forks', body: 'Scan for (1) loose pieces and (2) squares your knight or queen can reach that attack two of them. Check that the forking piece will not be captured first.' },
    ],
  },
  {
    id: 'pins-skewers', title: 'Tactics: pins and skewers', level: 'Intermediate', minutes: 8,
    summary: 'Lines that freeze or force enemy pieces.',
    steps: [
      { type: 'text', title: 'Pins and skewers', body: 'A pin attacks a piece that cannot (or should not) move because a more valuable piece stands behind it. A skewer is the reverse: the valuable piece is in front, must move, and the piece behind it is captured. Both are made by bishops, rooks and queens.' },
      { type: 'quiz', fen: '8/8/8/r2k4/8/8/8/4K2R w - - 0 1', prompt: 'Skewer! Win the black rook by checking the king first.', answers: ['h1h5'], explanation: 'Rh5+ attacks the king; when it steps off the 5th rank, the rook behind it on a5 falls. That is a skewer: the valuable piece is in front.', hint: 'Put your rook on the same rank as both black pieces, with check.' },
      { type: 'mc', question: 'A piece that cannot move because it would expose the king is…', options: ['Skewered', 'Absolutely pinned', 'Forked'], correct: 1, explanation: 'An absolute pin: moving the pinned piece would be illegal because the king would be in check.' },
      { type: 'text', title: 'Defending against pins', body: 'Break a pin by interposing, attacking the pinning piece, moving the more valuable piece, or adding a defender. Avoid putting the king and queen on the same line with a rook or bishop that can reach it.' },
    ],
  },
  {
    id: 'discovered', title: 'Discovered and double attacks', level: 'Intermediate', minutes: 6,
    summary: 'Unleash a hidden attacker.',
    steps: [
      { type: 'text', title: 'Discovered attack', body: 'Move one piece out of the way to reveal an attack from a piece behind it. If the revealed attack is a check and the moving piece also makes a threat, you win material: the opponent can only deal with the check.' },
      { type: 'quiz', fen: '4k3/8/8/3q4/4B3/8/4R3/4K3 w - - 0 1', prompt: 'Capture the queen with a discovered check.', answers: ['e4d5'], explanation: 'Bxd5+ takes the queen, and moving the bishop uncovers the rook’s attack on the king along the e-file. Black must answer the check, so the queen is lost for free.', hint: 'The bishop is blocking your own rook.' },
      { type: 'text', title: 'Double check', body: 'When the discovered piece and the moving piece both give check, only a king move is possible. Double check is one of the most powerful tactical weapons.' },
    ],
  },
  {
    id: 'material', title: 'Trading and material', level: 'Intermediate', minutes: 5,
    summary: 'When to trade, when to hold on.',
    steps: [
      { type: 'text', title: 'Count, then trade', body: 'Before a capture, count attackers and defenders on the square. A trade is favourable when you give less than you take (for example, a knight for a rook is “the exchange”). When ahead in material, trade pieces; when behind, avoid it.' },
      { type: 'mc', question: 'A knight takes a pawn defended by a pawn. What happens in material terms?', options: ['You win a pawn', 'You lose about two points of material', 'It is an equal trade'], correct: 1, explanation: 'Knight (3) for pawn (1): you lose roughly 2 points unless you get compensation like a direct attack.' },
      { type: 'quiz', fen: '4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1', prompt: 'A free piece! Capture the loose queen.', answers: ['e3d5'], explanation: 'Always ask what is hanging first. Nxd5 wins a queen (9 points) for nothing.' },
    ],
  },
  {
    id: 'pawns', title: 'Pawn structure', level: 'Intermediate', minutes: 6,
    summary: 'Isolated, doubled and passed pawns.',
    steps: [
      { type: 'text', title: 'Pawns are the soul of chess', body: 'Pawns cannot move backwards, so every pawn move changes the position permanently.\n• Isolated pawn: no friendly pawn on adjacent files — a long-term target.\n• Doubled pawns: two on one file — less flexible.\n• Passed pawn: no enemy pawn can stop it on its way — a major asset, especially in endgames.' },
      { type: 'mc', question: 'Which is usually the biggest long-term asset?', options: ['A doubled pawn', 'An isolated pawn', 'A protected passed pawn'], correct: 2, explanation: 'A passed pawn supported by another pawn forces the opponent’s pieces to blockade it and ties them down.' },
      { type: 'board', fen: '8/8/3k4/8/3P4/8/8/3K4 w - - 0 1', caption: 'Opposition: kings face each other with one square between. The side that does NOT have to move holds the opposition.', marks: ['d1', 'd6'] },
    ],
  },
  {
    id: 'king-safety', title: 'King safety and attack', level: 'Advanced', minutes: 7,
    summary: 'Know when to attack and when to defend.',
    steps: [
      { type: 'text', title: 'Attack the weakened king', body: 'Attacks work when you have more pieces near the enemy king than it has defenders. Typical signs: pawn shield broken (h-, g-, f-pawns advanced), open lines toward the king, opposite-side castling. Sacrifices are justified only if calculation shows a forced gain.' },
      { type: 'quiz', fen: LEGAL_FEN, prompt: 'Légal’s mate. White gave up the queen and Bxf7+ drove the king to e7. Deliver checkmate.', answers: ['c3d5'], explanation: 'Nd5# is mate: the king on e7 is attacked by the knight, the knight on e5 and bishop on f7 cover d7, e6 and e8, and Black’s own pieces block every other square. Remember: a king stuck in the centre with undeveloped pieces is in danger.', hint: 'Look for a knight jump that gives check from d5.' },
      { type: 'text', title: 'Defensive habit', body: 'When your king is under attack, trade the attacker, add defenders near the king and avoid opening lines. Counter-attack only if it is faster.' },
    ],
  },
  {
    id: 'endgames', title: 'Essential endgames', level: 'Advanced', minutes: 9,
    summary: 'King and pawn endings, opposition and the Lucena position.',
    steps: [
      { type: 'text', title: 'King and pawn vs king', body: 'If your king is in front of the pawn (on the 6th rank for a pawn on the 5th, say), you win. Otherwise it often depends on the opposition. The “key squares” are the three squares directly ahead of the pawn.' },
      { type: 'quiz', fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1', prompt: 'King and pawn: White to move. Step aside with the king so the pawn can advance (win!).', answers: ['e6d6', 'e6f6'], explanation: 'With the king in front of the pawn on the 6th rank, White wins: Kd6/Kf6, then e6 and e7 forces the promotion.', hint: 'Keep the king in front of the pawn; do not push the pawn yet.' },
      { type: 'text', title: 'Rook endings', body: 'Rooks belong behind passed pawns. In the Lucena position (your king in front of your pawn on the 7th, rook behind), you “build a bridge” by moving your rook to the 4th rank. In the Philidor defence, keep your rook on the third rank until the pawn advances, then check from behind.' },
      { type: 'quiz', fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1', prompt: 'Lucena position — White to move wins. Start the bridge-building.', answers: ['c1d1', 'c1c4'], explanation: 'The textbook way is 1.Rd1+ Ke7 2.Rd4: the rook then shelters the king from checks (“building a bridge”). Intelligence rates 1.Rc4 equally — both lines win.' },
    ],
  },
  {
    id: 'thinking', title: 'The thinking process', level: 'Advanced', minutes: 6,
    summary: 'A repeatable routine that prevents blunders.',
    steps: [
      { type: 'text', title: 'Before every move', body: '1. What did my opponent’s last move do?\n2. What are the checks, captures and threats — for both sides?\n3. Which pieces are loose?\n4. Pick 2–3 candidate moves; for each, calculate the forcing replies.\n5. Blunder check: after my move, what can they do?' },
      { type: 'mc', question: 'You find a strong-looking move. What should you do next?', options: ['Play it at once to save time', 'Check what the opponent can do in reply, especially checks and captures', 'Look for a second plan and ignore this one'], correct: 1, explanation: 'Most blunders come from not checking the opponent’s forcing replies. Make “what can they do now?” a habit.' },
    ],
  },
]
