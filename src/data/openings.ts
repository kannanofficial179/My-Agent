export interface Line { name: string; moves: string; note: string }
export interface Opening {
  id: string
  name: string
  eco: string
  side: 'w' | 'b'            // the side the practice mode trains
  tagline: string
  moves: string              // main line (SAN, space separated)
  ideas: string[]
  plans: string[]
  mistakes: string[]
  traps: Line[]
  variations: Line[]
}

export const OPENINGS: Opening[] = [
  {
    id: 'italian', name: 'Italian Game', eco: 'C50–C54', side: 'w', tagline: 'Classical, open play: quick development and pressure on f7.',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O',
    ideas: ['The bishop on c4 eyes the weak f7 square.', 'White aims for the d4 pawn break to open the centre.', 'Quick castling and piece development before any attack.'],
    plans: ['Build a pawn centre with c3 and d4 (or d3 for a slower game).', 'Re-route the knight b1–d2–f1–g3.', 'Castle, then use Re1 and Nf1 to pressure the kingside.'],
    mistakes: ['Attacking with Ng5 too early against 3…Nf6.', 'Moving the queen out early (Qh5) and losing tempi.', 'Neglecting the centre while hunting for f7.'],
    traps: [
      { name: 'Légal’s mate', moves: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#', note: 'If Black captures the queen carelessly, a knight and bishop mate the king in the centre.' },
      { name: 'Fried Liver Attack', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3', note: 'White sacrifices a knight to drag the king out; Black must defend precisely.' },
    ],
    variations: [
      { name: 'Giuoco Piano', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+', note: 'The “quiet game”: both sides develop; c3–d4 is the thematic break.' },
      { name: 'Two Knights Defence', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5', note: 'Black counter-attacks; the knight on a5 hits the bishop.' },
      { name: 'Evans Gambit', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4', note: 'A pawn for a big centre and fast development.' },
    ],
  },
  {
    id: 'ruy-lopez', name: 'Ruy Lopez', eco: 'C60–C99', side: 'w', tagline: 'The Spanish Game: long-term pressure on the e5 pawn.',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
    ideas: ['Bb5 pressures the knight that defends e5.', 'White keeps a slight but lasting space advantage.', 'Rich middlegames with a flexible pawn structure.'],
    plans: ['Prepare d4 with c3 and Re1.', 'Retreat the bishop to b3 and keep the long diagonal.', 'Manoeuvre the knight Nb1–d2–f1–g3 against the kingside.'],
    mistakes: ['Capturing Bxc6 too early without a plan.', 'Forgetting that a premature d4 can lose the e4 pawn.', 'Allowing …d5 freeing breaks without preparation.'],
    traps: [
      { name: 'Noah’s Ark Trap', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4 c5 Qd5 Be6 Qc6+ Bd7 Qd5 c4', note: 'If White grabs on d4, …c5 and …c4 trap the bishop on b3.' },
    ],
    variations: [
      { name: 'Morphy Defence (Closed)', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O', note: 'The main line: a slow, strategic battle.' },
      { name: 'Berlin Defence', moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8', note: 'The “Berlin Wall”: queens off early, a solid endgame for Black.' },
      { name: 'Exchange Variation', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O', note: 'White gives up the bishop pair for a healthier kingside pawn majority.' },
    ],
  },
  {
    id: 'sicilian', name: 'Sicilian Defense', eco: 'B20–B99', side: 'b', tagline: 'Black’s sharpest, most popular answer to 1.e4.',
    moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6',
    ideas: ['Black trades the c-pawn for White’s d-pawn, getting a central pawn majority later.', 'The half-open c-file gives Black queenside counterplay.', 'Imbalanced structures — both sides play to win.'],
    plans: ['…e5 or …e6 to challenge the centre, …b5 to expand.', 'Pressure the c- and d-files with rooks.', 'Time …d5 to free the position.'],
    mistakes: ['Grabbing pawns while behind in development.', 'Ignoring White’s attack on the kingside.', 'Playing …e5 without checking d5 outposts.'],
    traps: [
      { name: 'Poisoned Pawn (Najdorf)', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Qb6 Qd2 Qxb2 Rb1 Qa3', note: 'Black takes b2, but the queen is exposed — a famously sharp, heavily analysed line.' },
    ],
    variations: [
      { name: 'Najdorf', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6', note: 'The most ambitious: …a6 prevents Nb5 and prepares …b5.' },
      { name: 'Dragon', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6', note: 'Fianchettoed bishop on g7 eyes the long diagonal. White often castles queenside and attacks.' },
      { name: 'Classical', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bg5 e6 Qd2', note: 'Solid development with a flexible structure.' },
      { name: 'Alapin', moves: 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6', note: 'White avoids open theory and builds a centre.' },
    ],
  },
  {
    id: 'french', name: 'French Defense', eco: 'C00–C19', side: 'b', tagline: 'Solid and counter-attacking, with a rock-solid pawn chain.',
    moves: 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 Bxe7 Qxe7 f4 O-O Nf3 c5',
    ideas: ['Black accepts a slightly cramped position in exchange for a solid centre.', 'Counter-attack White’s pawn chain with …c5 and …f6.', 'The light-squared bishop is the “problem piece”.'],
    plans: ['Strike the base of the chain: …c5, then …Nc6, …f6.', 'Trade or reactivate the light-squared bishop.', 'Use queenside pawn majority in the endgame.'],
    mistakes: ['Leaving the c8 bishop locked behind e6 forever.', 'Playing …dxe4 without a clear follow-up.', 'Underestimating a kingside attack.'],
    traps: [],
    variations: [
      { name: 'Classical', moves: 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 Bxe7 Qxe7 f4 O-O Nf3 c5', note: 'White keeps the centre; Black strikes at d4.' },
      { name: 'Winawer', moves: 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Qg4', note: 'Sharp: doubled c-pawns for White, pressure on the kingside.' },
      { name: 'Advance', moves: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3', note: 'White gains space; Black attacks d4.' },
      { name: 'Tarrasch', moves: 'e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3 Nc6 Ne2 cxd4 cxd4 f6', note: 'A flexible, positional system with Nd2.' },
    ],
  },
  {
    id: 'caro-kann', name: 'Caro-Kann Defense', eco: 'B10–B19', side: 'b', tagline: 'Rock-solid: Black gets a healthy structure and a free bishop.',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6',
    ideas: ['The c6 pawn supports …d5 without blocking the bishop.', 'Black develops the light-squared bishop outside the pawn chain.', 'A resilient endgame structure.'],
    plans: ['Complete development with …e6, …Ngf6 and …Be7.', 'Trade pieces — Black is rarely worse in endgames.', 'Break with …c5 at the right moment.'],
    mistakes: ['Developing the knight to f6 too early on d7 squares and falling for the smothered mate.', 'Rushing …Qb6 and neglecting development.', 'Passive play in the Advance variation.'],
    traps: [
      { name: 'Smothered mate', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6 Nd6#', note: 'After 5.Qe2 the e7 pawn is pinned; …Ngf6?? allows a knight mate on d6.' },
    ],
    variations: [
      { name: 'Classical', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6', note: 'Black gets a solid, comfortable game.' },
      { name: 'Advance', moves: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3', note: 'The bishop gets out before …e6.' },
      { name: 'Exchange', moves: 'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4', note: 'Symmetrical structure; Black must watch the minority attack.' },
      { name: 'Panov Attack', moves: 'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Be7 cxd5 Nxd5 Bd3', note: 'White gets an isolated queen pawn with active pieces.' },
    ],
  },
  {
    id: 'queens-gambit', name: 'Queen’s Gambit', eco: 'D06–D69', side: 'w', tagline: 'White offers a wing pawn to take the centre — the classical choice.',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6 Bd3 dxc4 Bxc4 Nd5',
    ideas: ['The gambit is not really a gambit: Black cannot hold the c4 pawn without concessions.', 'White fights for the centre and a space advantage.', 'Pin on the f6 knight with Bg5.'],
    plans: ['Maintain the centre with e3 and Nf3.', 'Use the queenside majority (minority attack) in exchange structures.', 'Develop with Bd3 and castle.'],
    mistakes: ['Capturing on d5 too early with the knight (Elephant Trap).', 'Moving the c-pawn so the structure becomes loose.', 'Delaying development to regain c4.'],
    traps: [
      { name: 'Elephant Trap', moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8', note: 'White grabs a pawn on d5 and “wins” the queen, but after the checks Black wins back both queens and ends a piece up for a pawn.' },
    ],
    variations: [
      { name: 'Queen’s Gambit Declined', moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6 Bd3 dxc4 Bxc4 Nd5', note: 'The main classical line.' },
      { name: 'Queen’s Gambit Accepted', moves: 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6 Qe2 b5 Bb3 Bb7', note: 'Black takes the pawn and gives it back for activity.' },
      { name: 'Slav Defence', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O Nbd7', note: 'Black supports d5 with c6 and keeps the bishop free.' },
    ],
  },
  {
    id: 'kings-indian', name: 'King’s Indian Defense', eco: 'E60–E99', side: 'b', tagline: 'A hypermodern fighting defence: let White build the centre, then attack it.',
    moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7 Ne1 Nd7 Be3 f5',
    ideas: ['Black fianchettos the bishop and allows White a big centre to undermine later.', 'The e5 break and the kingside pawn storm (…f5, …g5).', 'Sharp, double-edged play with opposite-wing attacks.'],
    plans: ['After d5, attack with …f5 and …g5, aiming at the white king.', 'Trade the dark-squared bishops only when it helps the attack.', 'Keep the g7 bishop as a monster on the long diagonal.'],
    mistakes: ['Playing slowly while White gains time on the queenside.', 'Committing …f5 without piece support.', 'Ignoring the c4–c5 break.'],
    traps: [],
    variations: [
      { name: 'Classical', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7 Ne1 Nd7 Be3 f5', note: 'The most principled fight: pawn storm against the king.' },
      { name: 'Sämisch', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3 e5 d5 Nh5 Qd2 f5 O-O-O', note: 'White builds a strong centre and castles queenside, setting up a mutual pawn-storm race.' },
      { name: 'Fianchetto', moves: 'd4 Nf6 c4 g6 Nf3 Bg7 g3 O-O Bg2 d6 O-O Nbd7 Nc3 e5 e4 c6', note: 'A quieter system; Black has an easy game.' },
    ],
  },
  {
    id: 'london', name: 'London System', eco: 'D02', side: 'w', tagline: 'A reliable system: same set-up against almost anything.',
    moves: 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O Bd3',
    ideas: ['Develop the dark bishop outside the pawn chain before playing e3.', 'A compact pawn structure with c3, d4, e3.', 'Low theory burden: the plan stays the same.'],
    plans: ['Complete the set-up: Nf3, e3, Bd3, c3, Nbd2, O-O.', 'Break with e4 or c4 at the right moment.', 'Meet …Bxf4 by recapturing with the e-pawn for a strong centre.'],
    mistakes: ['Playing passively against …c5 and …Qb6 (the b2 pawn).', 'Forgetting to protect the bishop on f4.', 'Delaying castling.'],
    traps: [],
    variations: [
      { name: 'Main set-up vs …c5', moves: 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O Bd3', note: 'The typical Black reply; White keeps a solid centre.' },
      { name: 'vs the King’s Indian set-up', moves: 'd4 Nf6 Bf4 g6 Nf3 Bg7 e3 d6 h3 O-O Be2 Nbd7', note: 'The h3 move gives the bishop a retreat on h2.' },
      { name: 'Early …Qb6', moves: 'd4 d5 Bf4 c5 e3 Nc6 c3 Qb6 Qb3 c4 Qxb6 axb6 Nd2 e6', note: 'Black asks about b2; White answers by trading queens.' },
    ],
  },
  {
    id: 'english', name: 'English Opening', eco: 'A10–A39', side: 'w', tagline: 'Flexible: control d5 from the flank and decide the structure later.',
    moves: 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5 Bg2 Nb6 O-O Be7 d3 O-O',
    ideas: ['The c-pawn fights for d5 and keeps options open for the centre.', 'A fianchettoed bishop on g2 exerts long-range pressure.', 'Transpositions into many structures are possible.'],
    plans: ['Complete the fianchetto and castle.', 'Strike with d4 or b4 depending on the structure.', 'Use the d5 square and c-file pressure.'],
    mistakes: ['Passive play: forgetting to challenge the centre.', 'Allowing …d5–d4 gaining space with tempo.', 'Misplacing the knights.'],
    traps: [],
    variations: [
      { name: 'Reversed Sicilian', moves: 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5 Bg2 Nb6 O-O Be7 d3 O-O', note: 'A Sicilian with an extra tempo for White.' },
      { name: 'Symmetrical', moves: 'c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 Nf3 e6 O-O Nge7 d4 cxd4 Nxd4 O-O', note: 'Both sides mirror; White opens the centre with d4.' },
      { name: 'Four Knights', moves: 'c4 e5 Nc3 Nf6 Nf3 Nc6 e3 Bb4 Qc2 Bxc3 Qxc3 O-O', note: 'A solid, strategic line with the bishop pair at stake.' },
    ],
  },
  {
    id: 'scandinavian', name: 'Scandinavian Defense', eco: 'B01', side: 'b', tagline: 'Immediate action: Black challenges e4 on move one.',
    moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6 Qe2 Bb4 O-O-O Nbd7',
    ideas: ['Black opens the position right away and gets simple development.', 'The queen comes out early, so Black must be careful about tempo loss.', 'A solid structure with few weaknesses.'],
    plans: ['Develop quickly with …Nf6, …c6, …Bf5 and …e6.', 'Castle and restrain the white centre.', 'Look for the break …c5 or …e5.'],
    mistakes: ['Moving the queen repeatedly and falling behind in development.', 'Forgetting to guard the d-pawn after Nc3.', 'Putting the bishop on g4 too early without a plan.'],
    traps: [],
    variations: [
      { name: 'Main Line (Qa5)', moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6 Qe2 Bb4 O-O-O Nbd7', note: 'The queen retreats to a5 and eyes the knight on c3.' },
      { name: 'Modern (2…Nf6)', moves: 'e4 d5 exd5 Nf6 d4 Nxd5 Nf3 g6 Be2 Bg7 O-O O-O c4 Nb6 Nc3', note: 'Black recaptures with a knight and avoids tempo loss.' },
      { name: 'Portuguese Gambit', moves: 'e4 d5 exd5 Nf6 d4 Bg4 f3 Bf5 c4 e6 dxe6 Bxe6 d5 Bf5', note: 'Black sacrifices a pawn for active pieces.' },
    ],
  },
]

/** Flat list of every named line, used for opening detection from imported PGNs. */
export function allNamedLines(): { name: string; moves: string[] }[] {
  const out: { name: string; moves: string[] }[] = []
  for (const o of OPENINGS) {
    out.push({ name: o.name, moves: o.moves.split(' ') })
    for (const v of o.variations) out.push({ name: `${o.name}: ${v.name}`, moves: v.moves.split(' ') })
  }
  // Short stems so early positions still get a name.
  const stems: [string, string][] = [
    ['e4 e5 Nf3 Nc6 Bc4', 'Italian Game'], ['e4 e5 Nf3 Nc6 Bb5', 'Ruy Lopez'], ['e4 c5', 'Sicilian Defense'], ['e4 e6', 'French Defense'],
    ['e4 c6', 'Caro-Kann Defense'], ['d4 d5 c4', 'Queen’s Gambit'], ['d4 Nf6 c4 g6', 'King’s Indian Defense'], ['c4', 'English Opening'],
    ['e4 d5', 'Scandinavian Defense'], ['d4 d5 Bf4', 'London System'], ['d4 Nf6 Bf4', 'London System'], ['e4 e5', 'Open Game'], ['d4 d5', 'Closed Game'],
  ]
  for (const [m, name] of stems) out.push({ name, moves: m.split(' ') })
  return out
}

/** Name of the longest named line that is a prefix of `sans`. */
export function detectOpening(sans: string[]): string | null {
  let best: { name: string; len: number } | null = null
  for (const l of allNamedLines()) {
    if (l.moves.length > sans.length) continue
    if (l.moves.every((m, i) => sans[i] === m) && (!best || l.moves.length > best.len)) best = { name: l.name, len: l.moves.length }
  }
  return best?.name ?? null
}
