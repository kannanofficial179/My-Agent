/** "Play En Anbe", "Paiya movie song podu" → the name to look for. Moods, transport words and games are left to their own parsers. */
export interface PlayName { query: string; many: boolean; thanglish: boolean }

const NOT_A_NAME = /\b(music|favou?rites?|playlist|queue|chess|game|sudoku|puzzle|minesweeper|nonogram|picross|hanoi|memory|sliding|white|black|against|with me|pawn|knight|bishop|rook|castle|dark|light|mode|theme|timer|reminder|remind|note|task|alarm|mail|offline|downloaded|local|imported|recent(ly)?|latest|newest|last|previous|next|yesterday|today|added|saved|all|something|anything|random|surprise|vibes?|mass|melody|melodies|sad|happy|romantic|love songs?|relax\w*|calm|chill|party|workout|gym|focus|study|sleep|devotional|instrumental|nostalgi\w*|feel ?good|energetic|lofi|lo-fi|classical|travel|similar|same|like this|this|that|it|them|first|second|third|fourth|fifth|volume|again)\b/
const LANGUAGE_ONLY = /^(some |old |new )?(tamil|hindi|english|telugu|malayalam|kannada)$/
const FILLER_ONLY = /^(a|an|the|some|any|one|my|me|songs?|tracks?|tunes?|paatu|pattu|padal|oru|nalla|enakku)$/

export function parsePlayName(text: string): PlayName | null {
  const t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim()
  if (/https?:|youtu\.?be/.test(t)) return null
  const en = /^(?:please |can you |could you )*(?:play|put on)(?: me)? (.+?)(?: please)?$/.exec(t)
  const ta = en ? null : /^(.+?) (?:podu|podunga|poodu|play pannu(?:nga)?|play panu|kekkanum|ketkanum)$/.exec(t)
  let raw = (en ?? ta)?.[1]
  if (!raw || /^([nbrqk]?[a-h]?[1-8]?x?[a-h][1-8]|o-o(-o)?)\b/.test(raw)) return null
  const many = /\b(songs|movie|film|padam|album)\b/.test(raw) || /\bsongs by\b/.test(raw)
  raw = raw.replace(/^(the |a |an )?(song|track)s? (called |named |titled |from |by )?/, '').replace(/^(the|a|an|some) /, '')
    .replace(/\b(movie|film|padam|album)\b/g, ' ').replace(/\b(songs?|tracks?|paatu|pattu|padal)\b\s*$/g, ' ').replace(/\b(songs?|paatu|pattu) (from|by)\b/g, ' ')
    .replace(/\b(enakku|oru|konjam)\b/g, ' ').replace(/\s+/g, ' ').trim()
  if (!raw || FILLER_ONLY.test(raw) || LANGUAGE_ONLY.test(raw) || NOT_A_NAME.test(raw)) return null
  return { query: raw, many, thanglish: !!ta }
}
