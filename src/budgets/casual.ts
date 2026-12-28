/**
 * The way people really type about money → the plain sentence the reader in talk.ts knows.
 * “user A provide a 7000 for train us” → “A paid 7000 for train, split between everyone”. Also other word orders, “7k”, and Thanglish
 * (“A train ku 7000 kuduthan”). It only rewrites when a person, an amount and a purpose are all really there; otherwise it answers null.
 */
export interface People { /** Known names and nicknames as one pattern. */ P: string; /** An everyday thing people pay for. */ thing: (s: string) => boolean }

const N = '(?:₹|\\$|€|£|rs\\.?\\s*|inr\\s*)?\\d[\\d,]*(?:\\.\\d+)?k?(?:\\s*[-+*/×÷x]\\s*\\d[\\d,]*(?:\\.\\d+)?)*'
const CUR = '(?:\\s*(?:rupees?|rupess|rs\\.?|inr|bucks|/-))?'
const VERB = '(?:provid(?:e[sd]?|ing)|giv(?:es?|en|ing)|gave|pay(?:s|ed|ing)?|paid|spen(?:ds?|t|ding)|puts?|shelled out|forked out|covered|handled|bore|sponsored|gpay(?:ed)?|bought|buys?)'
const AUX = '(?:is|has|have|had|was|did|just|already|only|alone|also|bro|da)'
const ALL = '(?:all of us|us all|we all|all of them|us|everyone|everybody|every one|all|all members|(?:our|the|whole|full|entire)(?: whole| full| entire)? (?:gang|group|team|friends|family|squad))'
const TA_VERB = /\s+(?:k[ou]d(?:u)?th?(?:aan|an|aanga|anga|aar|ar|aa|a|een|en|om|om|u|iruk\w*|irunth\w*)|pott?(?:aan|an|aanga|anga|aar|ar|een|en|om|a)|kat+[iu]?n?(?:aan|an|aanga|anga|aar|ar|een|en|om|a)|(?:selavu|selvu|pay|spend)\s+(?:pann?|senj|seith)\w+)(?:\s+(?:da|bro|pa|machan|macha|nga))?$/i
const TA_ALL = /\s*\b(?:el+[ao]a?r(?:uk+um|ukaga(?:vum)?|kum|um)|namak+u|en?gal(?:uk+u)|nam(?:ma)? el+[ao]a?r\w*)\b\s*/i
const ONES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, a: 1, an: 1 }
const BIG: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000, lac: 100000, crore: 10000000 }

/** “7 thousand”, “seven thousand”, “1.5 lakh” → digits. */
export const digits = (s: string) => s.replace(new RegExp(`\\b(\\d+(?:\\.\\d+)?|${Object.keys(ONES).join('|')})\\s+(${Object.keys(BIG).join('|')})\\b`, 'gi'), (_m, n: string, b: string) => String(Math.round((ONES[n.toLowerCase()] ?? Number(n)) * BIG[b.toLowerCase()] * 100) / 100))

const ask = (t: string, P: string): string | null => {
  const S = `(${P}|i|me|we)`, D = `(?:to|for)?\\s*(${P}|me)`, GIVE = '(?:needs?|has|have|had|wants?|should|must|supposed|got)\\s*(?:to)?\\s*(?:give|pay|return|repay|send)(?:\\s+back)?'; let m: RegExpExecArray | null
  if ((m = new RegExp(`^(?:total\\s+)?how much\\s+(?:money\\s+|total\\s+)?(?:is\\s+|does\\s+|do\\s+)?${S}\\s+${GIVE}(?:\\s+${D})?$`, 'i').exec(t))) return `how much does ${/^me$/i.test(m[1]) ? 'i' : m[1]} owe`
  if ((m = new RegExp(`^who(?:\\s+all)?\\s+(?:still\\s+)?${GIVE}(?:\\s+(?:money|cash))?\\s+${D}$`, 'i').exec(t))) return `who owes ${m[1]}`
  if (new RegExp(`^who(?:\\s+all)?\\s+(?:still\\s+)?${GIVE}(?:\\s+(?:money|cash))?$|^who(?:\\s+all)?\\s+(?:is\\s+)?(?:balance|pending)(?:\\s+to\\s+(?:give|pay))?$`, 'i').test(t)) return 'show pending repayments'
  if ((m = new RegExp(`^(?:total\\s+)?how much\\s+(?:money\\s+|total\\s+)?${S}\\s+(?:has\\s+|have\\s+|is\\s+)?${VERB}(?:\\s+(.+))?$`, 'i').exec(t)) || (m = new RegExp(`^${S}\\s+(?:total\\s+)?how much\\s+${VERB}(?:\\s+(.+))?$`, 'i').exec(t)) || (m = new RegExp(`^${S}\\s+ev+a?l+(?:o|u|a?vu)\\s+(?:selavu|spend|pay)(?:\\s+\\w+)?()$`, 'i').exec(t))) return `how much did ${m[1]} spend${m[2] ? ` ${m[2]}` : ''}`
  return /^(?:total(?:a)?\s+)?ev+a?l+(?:o|u|a?vu)\s+selavu(?:\s+\w+)?$|^(?:the\s+)?total\s+how much(?:\s+(?:spent|spend|came))?$/i.test(t) ? 'how much did we spend' : null
}

export function casual(raw: string, { P, thing }: People, places: string): string | null {
  let t = digits(raw).replace(/\/-/g, '').replace(/\b(?:machan|macha|machi|dude|guys)\b[\s,]*/gi, '').trim()
  if (/^(?:total|how|who|ev+a?l)/i.test(t) || /\b(?:how much|ev+a?l+(?:o|u|a?vu))\b/i.test(t)) return ask(t, P)
  if (/\b(?:back|returned|repaid|loan|lent|borrowed|salary|income|bonus|not|don't|didn't|will|if|when|should|remind)\b|\?/i.test(t)) return null
  // the end of the sentence that the reader already understands is put back untouched
  let end = ''
  for (const re of [places ? new RegExp(`\\s+(?:in|on|to|into|under|for)\\s+(?:the |my |our )?(?:${places})(?:\\s+(?:budget|group|tracker|trip))?$`, 'i') : null, /\s*,?\s*(?:yesterday|today|just now|now)$/i, /[\s,]+(?:and\s+)?(?:it was\s+)?(?:split|shared?|divided?)\b.*$/i]) { const m = re?.exec(t); if (m && m.index > 0) { end = t.slice(m.index) + end; t = t.slice(0, m.index) } }
  const S = `(?:(?:user|member|person|friend|mr|our friend)\\s+)?(${P}|i|we|me)`, any = `(?:(?:user|member|person|friend)\\s+(\\p{L}[\\p{L}]{0,20})|${S})`, A = `(?:an?\\s+|the\\s+|some\\s+|total\\s+|only\\s+|full\\s+|amount\\s+(?:of\\s+)?)*(${N})${CUR}`, V = `(?:(?:${AUX})\\s+)*${VERB}`
  let all = false, who = '', much = '', obj = '', sure = false, m: RegExpExecArray | null

  const late = new RegExp(`${TA_ALL.source}$`, 'i'); if (late.test(t) && TA_VERB.test(t.replace(late, ''))) { all = true; t = t.replace(late, '') }
  // “C gave A 1750”: a capital A right before the amount is the person A, not “a 1750”
  if (/\sA\s+[₹\d]/.test(t) && new RegExp(`^(?:${P})$`, 'i').test('A') && (m = new RegExp(`^${S}\\s+${V}\\s+A\\s+(${N})${CUR}$`, 'i').exec(t)) && !/^a$/i.test(m[1])) return `${m[1]} gave ${m[2]} to A${end}`
  if (TA_VERB.test(t)) {   // “A train ku 7000 kuduthan”: the verb is last, the rest comes in any order
    t = t.replace(TA_VERB, ''); if (TA_ALL.test(t)) { all = true; t = t.replace(TA_ALL, ' ').trim() }
    const n = new RegExp(`(?<![\\p{L}\\d])${N}${CUR}(?!\\p{L})`, 'iu').exec(t); if (!n) return null; much = n[0]; t = t.replace(n[0], ' ')
    const s = new RegExp(`(?<!\\p{L})(${P}|naan|nan|naa|i|naanga|nanga|we)(?!\\p{L})`, 'iu').exec(t); if (!s) return null; who = /^na{1,2}n?$/i.test(s[1]) ? 'i' : /^na{1,2}nga$/i.test(s[1]) ? 'we' : s[1]; t = t.replace(s[0], ' ').replace(/\s+/g, ' ').trim()
    const k = /^(.+?)(?:\s+|-)?(?:u?k+(?:u|aga)|for)$/i.exec(t); if (!k) return null; obj = k[1].trim(); sure = true
  } else {
    const tail = new RegExp(`[\\s,]+(?:(?:for|to|between|among|with)\\s+)?${ALL}$`, 'i').exec(t); if (tail && new RegExp(N).test(t.slice(0, tail.index))) { all = true; t = t.slice(0, tail.index) }
    const early = new RegExp(`(${N}${CUR})\\s+(?:for|to)\\s+${ALL}\\s+(?=for\\s)`, 'i'); if (early.test(t)) { all = true; t = t.replace(early, '$1 ') }
    if ((m = new RegExp(`^${any}\\s+${V}\\s+${A}(?:\\s+(for|on|towards|to buy)?\\s*(.+))?$`, 'iu').exec(t))) { who = m[1] ?? m[2]; much = m[3]; obj = m[5] ?? ''; sure = !!m[4] || !obj; if (!obj && !all) return `${who} paid ${much}${end}` }
    else if ((m = new RegExp(`^${any}\\s+${V}\\s+(for\\s+|on\\s+)?(.+?)\\s+(?:for\\s+|is\\s+|cost\\s+|at\\s+)?${A}$`, 'iu').exec(t))) { who = m[1] ?? m[2]; obj = m[4]; much = m[5]; sure = !!m[3] }
    else if ((m = new RegExp(`^(?:add\\s+)?${A}\\s+(?:for\\s+|on\\s+)?(.+?)[\\s,]+(?:(paid|given|spent|provided)\\s+)?by\\s+${any}$`, 'iu').exec(t))) { much = m[1]; obj = m[2]; sure = !!m[3]; who = m[4] ?? m[5] }
    else if ((m = new RegExp(`^(?:add\\s+)?(?:for\\s+)?(.+?)\\s+(?:cost\\s+|was\\s+|is\\s+|for\\s+)?${A}[\\s,]+(?:(paid|given|spent|provided)\\s+)?by\\s+${any}$`, 'iu').exec(t))) { obj = m[1]; much = m[2]; sure = !!m[3]; who = m[4] ?? m[5] }
    else if ((m = new RegExp(`^${A}\\s+(?:for\\s+|on\\s+)?(.+?)[\\s,]+${any}\\s+${V}$`, 'iu').exec(t))) { much = m[1]; obj = m[2]; who = m[3] ?? m[4]; sure = true }
    else if ((m = new RegExp(`^(?:for\\s+)?(.+?)\\s+(?:cost\\s+|was\\s+|is\\s+)?${A}[\\s,]+${any}\\s+${V}$`, 'iu').exec(t))) { obj = m[1]; much = m[2]; who = m[3] ?? m[4]; sure = true }
    else return null
  }
  obj = obj.replace(/^(?:for|on|the|a|an)\s+/i, '').replace(/[\s,]+$/, ''); const share = all ? ', split between everyone' : ''; who = /^me$/i.test(who) ? 'i' : who
  if (/\d|\bexpenses?\b|\bcategory\b/i.test(obj)) return null   // an itemised or already exact sentence: the reader takes it as it is
  if (!obj) return all ? `${who} spent ${much}${share}${end}` : null
  // “A gave Durai 500”, “A gave 500 to Durai”: money from one person to another, never an expense
  const to = new RegExp(`^(?:to\\s+)?(${P}|me)$`, 'i').exec(obj); if (to) return all ? null : `${who} gave ${much} to ${to[1]}${end}`
  if (/^to\s/i.test(obj) || /^(?:his|her|their|the|my|our)?\s*(?:share|contribution|part|dues?|fund|budget|pool|kitty)\b/i.test(obj)) return null
  if (!sure && !thing(obj)) return null
  const forWho = new RegExp(`^(.+?)[\\s,]+(?:only\\s+|just\\s+)?for\\s+((?:${P}|me|myself)(?:\\s*(?:,|&|and)\\s*(?:${P}|me|myself))*)(?:\\s+only)?$`, 'i').exec(obj)
  if (/\b(?:times|each|once|twice|thrice)\b/i.test(obj)) return `${who} paid ${much} for ${obj}${share}${end}`
  return forWho && !all ? `${who} paid ${much} for ${forWho[1]}, split between ${forWho[2]}${end}` : `${who} paid ${much} for ${obj}${share}${end}`
}
