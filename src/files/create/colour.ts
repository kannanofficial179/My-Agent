/** The colours a made document can have. Only the decoration changes: header rows, lines, headings and slide titles. Words stay dark on pale, so every choice can be read and printed. */
import type { Spec } from '../types'

export interface Colour { id: string; name: string; /** Headings. */ strong: string; /** Header rows. */ tint: string; line: string; mark: string; /** Slide background, code. */ pale: string }
export const COLOURS: Colour[] = [
  { id: 'gold', name: 'gold', strong: '755B2F', tint: 'F1E9D8', line: 'D8CFBB', mark: 'C9A96A', pale: 'FBF8F0' },
  { id: 'blue', name: 'blue', strong: '1F4E8C', tint: 'DCE8F7', line: 'B7CBE6', mark: '5B8FD0', pale: 'F5F9FE' },
  { id: 'green', name: 'green', strong: '2B6440', tint: 'DDF0E2', line: 'B5D6BF', mark: '5FA777', pale: 'F5FBF6' },
  { id: 'purple', name: 'purple', strong: '5B3E91', tint: 'E8E0F6', line: 'CBBDE6', mark: '9478C9', pale: 'FAF7FE' },
  { id: 'red', name: 'red', strong: '98302F', tint: 'F9E0DE', line: 'E8BDBA', mark: 'CF6A66', pale: 'FEF7F6' },
  { id: 'orange', name: 'orange', strong: '96490F', tint: 'FCE6D2', line: 'EDC7A3', mark: 'DD8B47', pale: 'FFF9F3' },
  { id: 'teal', name: 'teal', strong: '15615F', tint: 'D8EFEE', line: 'AFD6D4', mark: '4FA6A2', pale: 'F3FBFB' },
  { id: 'pink', name: 'pink', strong: '9A2F63', tint: 'FBE0EC', line: 'ECBBD1', mark: 'D66E9E', pale: 'FEF6FA' },
  { id: 'grey', name: 'grey', strong: '3F444B', tint: 'E8EAED', line: 'C9CDD2', mark: '8B929B', pale: 'F8F9FA' },
]
const NAMES: [RegExp, string][] = [[/\b(?:gold(?:en)?|yellow|manjal|beige|brown)\b|மஞ்சள்/i, 'gold'], [/\b(?:blue|navy|neelam|neela)\b|நீல(?:ம்|மாக)?/i, 'blue'], [/\b(?:green|pachai)\b|பச்சை/i, 'green'], [/\b(?:purple|violet|lavender|oodha)\b|ஊதா/i, 'purple'], [/\b(?:red|maroon|sivappu|sigappu)\b|சிவப்பு/i, 'red'], [/\borange\b|ஆரஞ்சு/i, 'orange'], [/\b(?:teal|turquoise|cyan|aqua)\b/i, 'teal'], [/\b(?:pink|rose)\b|இளஞ்சிவப்பு/i, 'pink'], [/\b(?:gr[ae]y|black|silver)\b|சாம்பல்|கருப்பு/i, 'grey']]
export const colourOf = (spec: Spec): Colour => COLOURS.find((c) => c.id === spec.colour) ?? COLOURS[0]
const WORD = /\bcolou?r(?:s|ed|ful)?\b|\bniram\b|\bkalar\b|நிற(?:ம்|த்தில்|த்தை)?|கலர்/i
/** The app's own colours are changed elsewhere. */
const APP = /\b(?:theme|accent|hobbay|app|screen|orb|glow|control|mode|wallpaper|bobo['’]?s)\b/i
export interface ColourAsk { to?: string; other: boolean }
/** "Need another colour", "make it blue", "vera colour venum". Null when the message isn't about colour. */
export function colourAsk(text: string): ColourAsk | null {
  const t = text.trim(); if (APP.test(t) || /^(?:what|which|why|how|who|when|is|are|does|did)\b/i.test(t)) return null
  const to = NAMES.find(([re]) => re.test(t))?.[1]; const n = t.split(/\s+/).length; const word = WORD.test(t)
  if (word ? n > 16 : !(to && (n <= 4 || (n <= 9 && /\b(?:make|change|turn|try|use|want|need|prefer|give|put|maathu|maatru|venum|pannu)\b|மாற்று|வேண்டும்/i.test(t))))) return null
  return { to, other: !to }
}
/** The next colour that this document hasn't had yet. */
export function nextColour(spec: Spec, had: (string | undefined)[]): Colour { const seen = new Set([colourOf(spec).id, ...had.map((x) => x ?? 'gold')]); const at = COLOURS.indexOf(colourOf(spec)); const order = [...COLOURS.slice(at + 1), ...COLOURS.slice(0, at)]; return order.find((c) => !seen.has(c.id)) ?? order[0] }
/** Puts a colour in place of the house gold. Only whole attribute values are touched; text in a document has its quotes escaped, so it can't match. */
export function paint(xml: string, spec: Spec): string {
  const c = colourOf(spec), g = COLOURS[0]; if (c === g) return xml
  const to: Record<string, string> = { [g.strong]: c.strong, [g.tint]: c.tint, [g.line]: c.line, C9BFA8: c.line, [g.mark]: c.mark, [g.pale]: c.pale, F6F3EA: c.pale }
  return xml.replace(/="(FF)?(755B2F|F1E9D8|D8CFBB|C9BFA8|C9A96A|FBF8F0|F6F3EA)"/g, (_, a: string | undefined, h: string) => `="${a ?? ''}${to[h]}"`)
}
