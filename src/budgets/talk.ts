/**
 * Everyday sentences about money → what was meant. Works from the names, budgets and expenses the person already has, by fixed patterns:
 * a word is a person only where a person belongs in the sentence, so “A paid 1200” is about A and “a gift” is not. Nothing is guessed:
 * what a sentence leaves out is left out here too, and Bobo asks for it.
 */
import { parseAmount } from './logic'
import { calculate, isSum } from './calc'
import type { RangeId } from './insight'
import { casual } from './casual'

export interface Ctx { budgets: { title: string; people: string[]; aliases?: Record<string, string> }[]; /** Names of recorded expenses, newest first. */ expenses?: string[]; /** People the person lent to or borrowed from. */ loans?: string[]; /** An expense was just discussed, so “that” and “another” mean something. */ recent?: boolean }
export type Target = { name?: string; amount?: number; last?: boolean }
export type MoneyIntent =
  | { kind: 'create'; title?: string; total?: number; currency?: string; purpose?: string; members: string[] }
  | { kind: 'expense'; name: string; amount?: number; items?: { name: string; quantity: number; unitPrice: number }[]; calc?: string; category?: string; paidBy?: string[] | 'fund'; split?: string[] | 'everyone'; date?: 'yesterday'; mine?: boolean; budget?: string }
  | { kind: 'again'; amount?: number; name?: string }
  | { kind: 'edit'; target: Target; amount?: number; category?: string }
  | { kind: 'remove'; target: Target; duplicate?: boolean; budget?: string }
  | { kind: 'move'; target: Target; to: string }
  | { kind: 'settle'; from: string; to: string; amount?: number; budget?: string }
  | { kind: 'ask'; what: 'personSpent' | 'most' | 'owedTo' | 'owes' | 'period' | 'topCategory' | 'left' | 'repayments'; person?: string; range?: RangeId; budget?: string }
  | { kind: 'entry'; entry: 'income' | 'lent' | 'borrowed' | 'opening'; amount: number; name?: string; person?: string }
  | { kind: 'loanBack'; person: string; amount?: number; toMe: boolean }
  | { kind: 'limit'; amount: number; category?: string }
  | { kind: 'mine'; what: 'spent' | 'balance' | 'income' | 'owed'; range: RangeId; category?: string }
  | { kind: 'stranger'; name: string }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const title = (s: string) => s.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase())
const lower = (s: string) => s.toLowerCase().trim()
const AMT = '((?:₹|\\$|€|£|rs\\.?|inr|usd)?\\s*\\d[\\d,]*(?:\\.\\d+)?\\s?k?(?:\\s*[-+*/×÷x]\\s*\\d[\\d,]*(?:\\.\\d+)?)*)(?:\\s*(?:rupees?|rs|inr|dollars?|bucks))?(?![\\d%]|\\s*(?:hours?|hrs?|minutes?|mins?|days?|weeks?|months?|years?|km|kms|kg|seconds?|am|pm|points?|calories|kcal|steps|times)\\b)'
const WORDS: Record<string, number> = { once: 1, twice: 2, thrice: 3, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 }
const TIMES = '(?:(once|twice|thrice)|(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\\s*times)'
const RANGES: [RegExp, RangeId][] = [[/\btoday(?:'?s)?\b/, 'today'], [/\bthis week(?:'?s)?\b/, 'week'], [/\blast month(?:'?s)?\b/, 'last'], [/\bthis month(?:'?s)?\b/, 'month'], [/\b(?:in total|overall|so far|till now|all time|altogether)\b/, 'all']]
const rangeIn = (t: string) => RANGES.find(([re]) => re.test(t))?.[1]

/** Where an everyday thing usually belongs. Only a starting point: the reply says which category was used. */
const PLACES: [RegExp, string][] = [
  [/\b(?:food|lunch|dinner|breakfast|brunch|snacks?|teas?|coffees?|juices?|meals?|biryani|dosas?|idlis?|parotta|pizzas?|burgers?|ice ?creams?|cakes?|drinks?|restaurant|swiggy|zomato|sa+p+a+[dt]+u?|sapad|tiffin|kaapi)\b/, 'Food'], [/\b(?:petrol|diesel|fuel|cabs?|taxis?|autos?|bus|trains?|flights?|uber|ola|rapido|metro|tolls?|parking|travel|transport)\b/, 'Transport'],
  [/\b(?:hotels?|rooms?|stay|lodge|resort|homestay|hostel)\b/, 'Stay'], [/\b(?:gifts?|presents?)\b/, 'Gifts'], [/\b(?:tickets?|entry fees?)\b/, 'Tickets'], [/\b(?:medicines?|doctor|hospital|tablets|medical|pharmacy)\b/, 'Medical'], [/\b(?:boating|movies?|games?|trek(?:king)?|activit(?:y|ies)|safari)\b/, 'Activities'],
  [/\b(?:clothes|shirts?|dress(?:es)?|shoes|shopping|amazon|flipkart)\b/, 'Shopping'], [/\b(?:grocer(?:y|ies)|vegetables?|veg|milk|rice|provisions)\b/, 'Groceries'], [/\b(?:rent|electricity|current bill|eb bill|water bill|gas|wifi|internet|recharge|bills?)\b/, 'Bills'],
]
/** Same meaning in the categories this budget really has: a budget without “Groceries” keeps vegetables under Food. */
export function guessCategory(what: string, have: string[]): string | undefined {
  const t = lower(what), own = have.find((c) => lower(c) !== 'other' && new RegExp(`\\b${esc(lower(c)).replace(/s$/, '')}s?\\b`).test(t)); if (own) return own
  const g = PLACES.find(([re]) => re.test(t))?.[1]; if (!g) return undefined
  const near: Record<string, string[]> = { Medical: ['Health'], Groceries: ['Food'], Activities: ['Fun'], Tickets: ['Fun'], Stay: ['Travel'], Bills: ['Home'] }
  return have.find((c) => lower(c).replace(/s$/, '') === lower(g).replace(/s$/, '')) ?? near[g]?.map((n) => have.find((c) => lower(c) === lower(n))).find(Boolean) ?? g
}

export const tidy = (raw: string) => raw.trim().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/^(?:hey |hi |ok |okay )?bobo[\s,:-]+/i, '').replace(/^(?:please|can you|could you|pls)\s+/i, '').replace(/[?!.\s]+$/g, '').replace(/\s+please$/i, '').replace(/\s+/g, ' ')

/** Everyone who can be meant, by name or by one of their other names; the answer is always the real name. */
function nameTable(c: Ctx, only?: string) { const m = new Map<string, string>(); for (const b of c.budgets) if (!only || b.title === only) { for (const p of b.people) m.set(lower(p), p); for (const [a, p] of Object.entries(b.aliases ?? {})) if (!m.has(lower(a))) m.set(lower(a), p) } return m }
const altOf = (keys: Iterable<string>) => [...keys].sort((a, b) => b.length - a.length).map(esc).join('|') || '$^'

/** “Durai, A and C”, “everyone”, “only him”: who shares. */
export function readPeople(raw: string, c: Ctx, only?: string): string[] | 'everyone' | 'fund' | null {
  const t = lower(raw).replace(/^(?:just|only|among|between|by|with|for|to)\s+/g, '').replace(/^(?:just|only)\s+/, '').replace(/\s+(?:equally|only|alone|each|too|as well)$/g, '').replace(/^all (?:the )?(?:four|five|six|three|two|\d+)(?: of (?:us|them))?$/, 'everyone')
  if (/^(?:the )?(?:shared |common )?(?:fund|pool|kitty|common money)$/.test(t)) return 'fund'
  if (/^(?:everyone|everybody|all|all of us|all of them|us all|us|we all|all members|all people|them all|(?:the |our )?(?:whole |full )?(?:group|gang|friends)|el+[ao]a?r(?:um|uk+um)|each of us|whole (?:team|group|family))$/.test(t)) return 'everyone'
  const names = nameTable(c, only), out: string[] = []
  for (const x of t.split(/\s*(?:,|&|\+|\band\b)\s*/).filter(Boolean)) { const n = /^(?:me|myself|i)$/.test(x) ? 'me' : names.get(x); if (!n) return null; if (!out.includes(n)) out.push(n) }
  return out.length ? out : null
}
const money = (s: string): { amount?: number; calc?: string } => { const t = s.trim(); if (isSum(t)) { const r = calculate(t); return 'error' in r ? {} : { amount: r.minor, calc: r.text } } return { amount: parseAmount(t.replace(/\s/g, '')) ?? undefined } }
const count = (a?: string, b?: string) => { const n = a ? WORDS[lower(a)] : b ? WORDS[lower(b)] ?? Number(b) : 0; return n > 0 && n <= 500 ? n : undefined }
const what = (s: string) => title(s.replace(/^(?:the|a|an|some|our|my|his|her|their)\s+/i, '').replace(/\s+(?:expenses?|items?)$/i, '').trim())

/** A casual sentence as a plain one, or null when there is nothing to rewrite. */
export function plain(raw: string, c: Ctx): string | null { const P = altOf(nameTable(c).keys()); return casual(tidy(raw), { P, thing: (s) => { const x = lower(s); return x.split(' ').length <= 4 && PLACES.some(([re]) => re.test(x.split(' ').slice(0, 2).join(' '))) } }, c.budgets.length ? c.budgets.map((b) => esc(lower(b.title))).join('|') : '') }

export function parseMoney(raw: string, c: Ctx): MoneyIntent | null {
  if (!raw || raw.length > 260) return null
  const easy = plain(raw, c); return (easy && read(easy, c)) || read(raw, c)
}
function read(raw: string, c: Ctx): MoneyIntent | null {
  let text = tidy(raw); if (!text || text.length > 220) return null
  let t = lower(text)

  // ---- starting a budget, group or tracker
  const make = /^(?:create|make|start|set up|setup|open|begin)\s+(?:me\s+)?(?:an?|the|new|another|our|my)?\s*(?:new\s+)?(.*?)\s*(?:expenses?\s+)?(budget|tracker|expense group|group|workspace)\b(.*)$/i.exec(text)
  if (make && !/\b(?:playlist|chat|study|note|habit|music|water|food|meal|plan)\b/i.test(make[1])) {
    const noun = lower(make[2]), rest = make[3].trim(), amt = new RegExp(`(?:^|\\b(?:of|for|with|worth|at)\\s+)${AMT}`, 'i').exec(rest), who = /\b(?:for|with|of|between|among)\s+(?!\W*\d)(.+?)(?=\s+(?:for|of|with)\s+\W*\d|$)/i.exec(rest)?.[1]
    const list = who?.split(/\s*(?:,|&|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean) ?? [], people = list.length > 1 && (noun.includes('group') || /\bwith\b/i.test(rest)) ? list : []
    const named = /\b(?:called|named|titled)\s+(.+?)(?=\s+(?:for|with|of|worth)\b|$)/i.exec(rest)?.[1], own = make[1].replace(/\b(?:shared|expense|expenses|personal|small|simple)\b/gi, '').trim(), about = !people.length && !named && who && !/^(?:me|us|myself)$/i.test(who) ? who : ''
    if (noun !== 'budget' ? own || people.length || named || (noun === 'tracker' && about) : (own || named || about) && !amt) {
      const name = named ?? (own ? `${own}${noun === 'budget' || noun === 'tracker' || /\b(?:trip|party|celebration|outing|expenses|event|group|room|house|family|office)\b/i.test(own) ? '' : ' group'}` : about)
      return { kind: 'create', title: name ? title(name.replace(/^(?:the|my|our|an?)\s+/i, '')) : undefined, total: amt ? money(amt[1]).amount : undefined, members: people.map((p) => (/^(?:me|myself|i)$/i.test(p) ? 'Me' : title(p))) }
    }
  }

  // ---- which budget is named at the end: “… in the Ooty trip”
  let budget: string | undefined
  for (const b of [...c.budgets].sort((a, z) => z.title.length - a.title.length)) {
    const m = new RegExp(`\\s+(?:in|on|to|into|under|for|from|of)\\s+(?:the |my |our )?${esc(lower(b.title))}(?:\\s+(?:budget|group|tracker|workspace))?$`).exec(t)
    if (m) { budget = b.title; if (!/^(?:move|shift|transfer|change|put)\b/.test(t)) { text = text.slice(0, m.index); t = lower(text) } break }
    if (new RegExp(`\\b${esc(lower(b.title))}\\b`).test(t)) { budget = b.title; break }
  }
  const names = nameTable(c, budget), P = altOf(names.keys()), real = (s: string) => (/^(?:i|me|myself|my)$/i.test(s.trim()) ? 'me' : names.get(lower(s)) ?? s)
  const range = rangeIn(t); let date: 'yesterday' | undefined
  if (/\byesterday$/.test(t)) { date = 'yesterday'; text = text.replace(/\s*,?\s*yesterday$/i, ''); t = lower(text) } else if (/\b(?:today|just now|now)$/.test(t) && /^(?:i|we|add|log|record)\b|\b(?:spent|paid|bought)\b/.test(t) && !/^how|^show|^what|^who/.test(t)) { text = text.replace(/\s*,?\s*(?:today|just now|now)$/i, ''); t = lower(text) }

  // ---- questions
  if (/^(?:how|who|what|which|show|list|tell|give|do|does|is|are|has|have)\b/.test(t)) {
    let m: RegExpExecArray | null
    if (c.budgets.length) {
      if ((m = new RegExp(`^how much (?:did|has|have|does) (${P}) (?:spend|spent|pay|paid|share)\\b`).exec(t)) || (m = new RegExp(`^(?:show|what (?:is|are|did|has)) (${P})(?:'s)? (?:expenses?|spending|total|share|spend|spent)`).exec(t))) if (!/\b(?:on|for) \w+/.test(t.slice(m[0].length))) return { kind: 'ask', what: 'personSpent', person: real(m[1]), range, budget }
      if (/^who (?:has )?(?:spent|paid|spend) (?:the )?(?:most|highest|more|maximum)\b|\bwho(?:'s| is) the (?:highest|biggest|top) (?:spender|payer)\b/.test(t)) return { kind: 'ask', what: 'most', range, budget }
      if ((m = new RegExp(`\\bhow much (?:does|do) (?:everyone|everybody|each(?: person)?|they|all|others|anyone|people) (?:still )?owe (${P})\\b|^who(?: all)? (?:still )?owes? (${P})\\b`).exec(t))) return { kind: 'ask', what: 'owedTo', person: real(m[1] ?? m[2]), budget }
      if ((m = new RegExp(`^(?:how much|what|whom?) (?:does|do) (${P}|i) (?:still )?owe\\b`).exec(t))) return { kind: 'ask', what: 'owes', person: real(m[1]), budget }
      if (/\bpending (?:re)?(?:payments?|settlements?)\b/.test(t) && /repay|settle/.test(t) || /\bwho (?:has|have|is|are)(?:n't| not)? (?:not |yet )?(?:yet )?(?:settled|to settle|repaid)\b/.test(t) && /n't|not|yet/.test(t) || /^who (?:still )?(?:needs|has) to (?:settle|repay|pay back)\b/.test(t)) return { kind: 'ask', what: 'repayments', budget }
      if (/^(?:which|what) category\b.*\b(?:most|highest|top|biggest|max(?:imum)?)\b|^(?:what|where) (?:are|do|did) we (?:spending|spend) (?:the )?most\b/.test(t)) return { kind: 'ask', what: 'topCategory', range, budget }
      if (/^how much (?:money |budget |cash )?(?:is |do we have |have we )?(?:left|remaining|remains)\b/.test(t) && !/\b(?:time|battery|storage|space)\b/.test(t)) return { kind: 'ask', what: 'left', budget }
    }
    if (range && /^(?:show|list|what (?:are|were)|give me)\b.*\b(?:expenses|spending|transactions)\b/.test(t)) return /\bmy\b/.test(t) && !budget ? { kind: 'mine', what: 'spent', range } : { kind: 'ask', what: 'period', range, budget }
    if (/^(?:what(?:'s| is)|show) my (?:available |current |total |money )*balance$|^how much money do i have\b/.test(t)) return { kind: 'mine', what: 'balance', range: 'all' }
    if ((m = /^how much (?:did|have|do) i (?:spend|spent)(?: (?:on|for) (.+?))?(?: (?:today|this week|this month|last month|in total|overall|so far))?$/.exec(t))) return { kind: 'mine', what: 'spent', range: range ?? 'month', category: m[1]?.trim() }
    if (!c.budgets.length && c.loans?.length && /^who(?: all)? (?:still )?owes? me\b/.test(t)) return { kind: 'mine', what: 'owed', range: 'all' }
    if (/^how much (?:did|have) i (?:earn|earned|make|receive|received|get)\b/.test(t)) return { kind: 'mine', what: 'income', range: range ?? 'month' }
    return null
  }

  // ---- corrections
  const known = (n: string) => { const x = lower(n).replace(/^(?:the|that|this|my|last)\s+/, ''); return c.expenses?.find((e) => lower(e) === x) ?? c.expenses?.find((e) => lower(e).includes(x) && x.length > 2) }
  const target = (s: string): Target | null => {
    let x = s.replace(/^(?:the|that|this|my|our)\s+/i, '').trim(), amount: number | undefined; const a = new RegExp(`^${AMT}\\s*`, 'i').exec(x); if (a) { amount = money(a[1]).amount; x = x.slice(a[0].length) }
    const marked = /\b(?:expense|transaction|entry|one|spending)$/i.test(x); x = x.replace(/\s*\b(?:expense|transaction|entry|one|spending)$/i, '').trim()
    if (!x || /^(?:last|latest|recent|previous|it|that|this)$/i.test(x)) return marked || amount || (c.recent && /^(?:it|that|this|last)?$/i.test(x)) ? { amount, last: !amount } : null
    x = x.replace(/^(?:last|latest)\s+/i, ''); const hit = known(x); return hit ? { name: hit, amount } : marked ? { name: x, amount } : null
  }
  if (c.expenses?.length) {
    let m: RegExpExecArray | null
    if (/^(?:remove|delete|clear|fix)\s+(?:the |any |all )?(?:duplicated?s?|double|repeated)(?:\s+(?:transactions?|expenses?|entr(?:y|ies)|ones?))?$/.test(t)) return { kind: 'remove', target: {}, duplicate: true, budget }
    if ((m = new RegExp(`^(?:change|update|correct|edit|make|set|fix)\\s+(.+?)\\s+(?:to|as|into)\\s+${AMT}$`, 'i').exec(text))) { const g = target(m[1]), v = money(m[2]).amount; if (g && v) return { kind: 'edit', target: g, amount: v } }
    if ((m = new RegExp(`^(?:no,?\\s+)?(?:actually,?\\s+)?(.+?)\\s+(?:was|is|were|should be|should have been)\\s+(?:actually\\s+|really\\s+|only\\s+)?${AMT}(?:,?\\s+not\\s+.+)?$`, 'i').exec(text))) { const g = target(m[1]), v = money(m[2]).amount; if (g && v) return { kind: 'edit', target: g, amount: v } }
    if ((m = /^(?:move|shift|transfer|change|put)\s+(.+?)\s+(?:to|into|under|in)\s+(?:the\s+|my\s+|our\s+)?(.+?)(\s+category)?$/i.exec(text))) {
      const g = target(m[1]), to = lower(m[2]).replace(/\s+(?:budget|group|tracker)$/, ''), b = m[3] ? undefined : c.budgets.find((x) => lower(x.title) === to) ?? (/^(?:my money|personal(?: money| budget)?)$/.test(to) ? { title: 'My money' } : undefined)
      if (g) return b ? { kind: 'move', target: g, to: b.title } : m[3] || /^[a-z ]{3,20}$/.test(to) ? { kind: 'edit', target: g, category: title(to) } : null
    }
    if ((m = /^(?:remove|delete|cancel|undo)\s+(.+)$/i.exec(text)) && !/\b(?:budget|category|task|note|reminder|alarm|event|playlist|song|from)\b/i.test(m[1])) { const g = target(m[1]); if (g && (g.name || g.last || g.amount) && (/\b(?:expense|transaction|entry|spending)$/i.test(m[1]) || !!g.name)) return { kind: 'remove', target: g, budget } }
  }
  if (c.recent) { const m = new RegExp(`^(?:and\\s+)?(?:add\\s+)?(?:another|one more|again)\\s+${AMT}(?:\\s+(?:for|on)\\s+(.+))?$`, 'i').exec(text); if (m) return { kind: 'again', amount: money(m[1]).amount, name: m[2] ? what(m[2]) : undefined }; if (/^(?:yes,? )?(?:add (?:it|that|the same)(?: once)?(?: again| anyway)|same again|(?:it(?:'s| is) )?(?:a )?(?:second|separate|different) one|add (?:it )?anyway)$/.test(t)) return { kind: 'again' } }

  // ---- money handed back
  if (c.budgets.length) {
    const Q = `(${P}|i|me)`; let m: RegExpExecArray | null
    if ((m = new RegExp(`^${Q}\\s+(?:has\\s+)?(?:returned|repaid|gave back|paid back|gave|sent|transferred|reimbursed)\\s+(?:back\\s+)?${AMT}\\s+(?:back\\s+)?to\\s+${Q}$`, 'i').exec(text)) && real(m[1]) !== real(m[3])) return { kind: 'settle', from: real(m[1]), to: real(m[3]), amount: money(m[2]).amount, budget }
    if ((m = new RegExp(`^${Q}\\s+(?:has\\s+)?(?:received|got|collected)\\s+(?:back\\s+)?${AMT}\\s+(?:back\\s+)?from\\s+${Q}$`, 'i').exec(text)) && real(m[1]) !== real(m[3])) return { kind: 'settle', from: real(m[3]), to: real(m[1]), amount: money(m[2]).amount, budget }
    if ((m = new RegExp(`^${Q}\\s+(?:has\\s+)?(?:settled(?: up)?|paid back|repaid|reimbursed)\\s+(?:with\\s+)?${Q}(?:\\s+(?:with\\s+)?${AMT})?$`, 'i').exec(text)) && real(m[1]) !== real(m[2])) return { kind: 'settle', from: real(m[1]), to: real(m[2]), amount: m[3] ? money(m[3]).amount : undefined, budget }
  }

  // ---- the person's own loans, income and limits
  {
    let m: RegExpExecArray | null
    if ((m = new RegExp(`^i\\s+(?:have\\s+)?(?:lent|loaned|gave)\\s+([\\p{L}][\\p{L} .]{0,30}?)\\s+${AMT}(?:\\s+as\\s+(?:a\\s+)?loan)?$`, 'iu').exec(text)) && (!/gave/i.test(text) || /loan$/i.test(text))) return { kind: 'entry', entry: 'lent', person: title(m[1]), amount: money(m[2]).amount! }
    if ((m = new RegExp(`^i\\s+(?:have\\s+)?(?:lent|loaned)\\s+${AMT}\\s+to\\s+([\\p{L}][\\p{L} .]{0,30})$`, 'iu').exec(text))) return { kind: 'entry', entry: 'lent', person: title(m[2]), amount: money(m[1]).amount! }
    if ((m = new RegExp(`^i\\s+(?:have\\s+)?borrowed\\s+${AMT}\\s+from\\s+([\\p{L}][\\p{L} .]{0,30})$`, 'iu').exec(text))) return { kind: 'entry', entry: 'borrowed', person: title(m[2]), amount: money(m[1]).amount! }
    const L = altOf((c.loans ?? []).map(lower)), who = (s: string) => c.loans!.find((x) => lower(x) === lower(s))!
    if (c.loans?.length) {
      if ((m = new RegExp(`^(${L})\\s+(?:has\\s+)?(?:paid|gave|returned)\\s+(?:me\\s+)?(?:back\\s+)?${AMT}(?:\\s+(?:back|to me))*$`, 'i').exec(text)) && /\b(?:back|returned|to me)\b/i.test(text)) return { kind: 'loanBack', person: who(m[1]), amount: money(m[2]).amount, toMe: true }
      if ((m = new RegExp(`^i\\s+(?:have\\s+)?(?:paid|gave|returned|repaid)\\s+(?:back\\s+)?(?:(${L})\\s+(?:back\\s+)?${AMT}|${AMT}\\s+(?:back\\s+)?to\\s+(${L}))$`, 'i').exec(text)) && /\b(?:back|returned|repaid)\b/i.test(text)) return { kind: 'loanBack', person: who(m[1] ?? m[4]), amount: money(m[2] ?? m[3]).amount, toMe: false }
    }
    if ((m = new RegExp(`^(?:i\\s+)?(?:got|received|earned|add|record)\\s+(?:my\\s+)?(?:an?\\s+)?(salary|income|bonus|pay|stipend|freelance(?: pay)?|refund|rent income|interest)\\s+(?:of\\s+)?${AMT}(?:\\s+from\\s+(.+))?$`, 'i').exec(text))) return { kind: 'entry', entry: 'income', amount: money(m[2]).amount!, name: title(m[3] ?? m[1]) }
    if ((m = new RegExp(`^(?:i\\s+)?(?:got|received|earned|add|record)\\s+${AMT}\\s+(?:as\\s+|for\\s+|from\\s+|in\\s+|of\\s+)?(?:my\\s+)?(salary|income|bonus|pay|stipend|freelance(?: work| pay)?|refund|interest)(?:\\s+from\\s+(.+))?$`, 'i').exec(text))) return { kind: 'entry', entry: 'income', amount: money(m[1]).amount!, name: title(m[3] ?? m[2]) }
    if ((m = new RegExp(`^set\\s+(?:my\\s+|a\\s+)?(?:monthly\\s+)?(?:(.+?)\\s+)?(?:spending\\s+|monthly\\s+)?(?:limit|budget)\\s+(?:to|of|at|as)\\s+${AMT}(?:\\s+(?:a|per|every)\\s+month)?$`, 'i').exec(text)) && !/\b(?:time|screen|speed|calorie|water|volume|usage|api|data)\b/i.test(m[1] ?? '') && !budget && !c.budgets.some((b) => lower(b.title) === lower(m![1] ?? ''))) return { kind: 'limit', amount: money(m[2]).amount!, category: m[1] && !/^(?:my|monthly|spending|overall|total)$/i.test(m[1]) ? title(m[1]) : undefined }
  }

  // ---- spending. The tail is read first: “…, split equally between everyone”, “… paid by A”
  let split: string[] | 'everyone' | undefined, paidBy: string[] | 'fund' | undefined, body = text
  const cut = (re: RegExp): string | null => { const m = re.exec(body); if (!m) return null; body = body.slice(0, m.index).replace(/[\s,]+$/, '') + body.slice(m.index + m[0].length); return m[1] }
  const payer = cut(/[\s,]+(?:and\s+)?(?:it was\s+)?paid by\s+(.+?)(?=[\s,]+(?:and\s+)?(?:it was\s+)?(?:split|shared?|divided?)\b|$)/i); if (payer !== null) { const w = readPeople(payer, c, budget); if (!w || w === 'everyone') return null; paidBy = w }
  const sharers = cut(/[\s,]+(?:and\s+)?(?:it was\s+)?(?:split|shared?|divided?)\s+(?:it\s+)?(?:equally\s+)?(?:only\s+)?(?:between|among|amongst|by|with|for|to)\s+(.+)$/i) ?? cut(/[\s,]+(?:just|only)\s+for\s+(.+)$/i) ?? cut(/[\s,]+for\s+(everyone|everybody|all of us|himself|herself|themselves|myself)$/i)
  const self = sharers !== null && /^(?:himself|herself|themselves|themself|him|her|his own use)$/i.test(sharers.trim())
  if (sharers !== null && !self) { const w = readPeople(sharers, c, budget); if (!w || w === 'fund') return null; split = w } else if (sharers === null && /[\s,]+(?:and\s+)?(?:split|share|divide)\s+(?:it\s+)?equally$/i.test(body)) { body = body.replace(/[\s,]+(?:and\s+)?(?:split|share|divide)\s+(?:it\s+)?equally$/i, ''); split = 'everyone' }

  const S = `(${P}|i|we)`, spend = (who: string | undefined, amountText: string, obj: string, times?: number): MoneyIntent | null => {
    const v = money(amountText); if (!v.amount) return null; const name = what(obj.replace(/[,\s]+$/, '')); if (!name || name.length > 60) return null
    const by = who === undefined ? undefined : lower(who) === 'we' ? undefined : real(who), pb = paidBy ?? (by ? [by] : undefined)
    return { kind: 'expense', name, amount: times && times > 1 ? undefined : v.amount, calc: v.calc, items: times && times > 1 ? [{ name, quantity: times, unitPrice: v.amount }] : undefined, paidBy: pb, split: self && Array.isArray(pb) ? pb : split, date, mine: by === 'me' || undefined, budget }
  }
  let m: RegExpExecArray | null
  // “Durai spent ₹100 on food five times”, “A paid 1200 for hotel”
  if ((m = new RegExp(`^${S}\\s+(?:have\\s+|has\\s+|just\\s+)?(?:spent|spend|paid)\\s+${AMT}\\s+(?:on|for)\\s+(.+?)(?:\\s+${TIMES})?$`, 'i').exec(body))) {
    if (/\bpaid\b/i.test(body) && /^(?:his|her|their|the|my|our)?\s*(?:share|contribution|part|dues?|fund|budget|pool|kitty)\b/i.test(m[3])) return null   // money into the fund, not an expense
    return spend(m[1], m[2], m[3], count(m[4], m[5]))
  }
  if ((m = new RegExp(`^${S}\\s+(?:spent|paid)\\s+${AMT}\\s+${TIMES}\\s+(?:on|for)\\s+(.+)$`, 'i').exec(body))) return spend(m[1], m[2], m[5], count(m[3], m[4]))
  // “Durai bought food five times at 100 each”
  if ((m = new RegExp(`^${S}\\s+(?:bought|purchased|got|ordered)\\s+(.+?)\\s+${TIMES}\\s+(?:at|for)\\s+${AMT}(?:\\s+(?:each|apiece|every time|per time|each time))?$`, 'i').exec(body))) return spend(m[1], m[5], m[2], count(m[3], m[4]))
  if ((m = new RegExp(`^${S}\\s+(?:bought|purchased|ordered)\\s+(\\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|twelve)\\s+(.+?)\\s+(?:at|for)\\s+${AMT}\\s+(?:each|apiece|per piece)$`, 'i').exec(body))) return spend(m[1], m[4], m[3], count(undefined, m[2]))
  if ((m = new RegExp(`^${S}\\s+(?:bought|purchased|ordered)\\s+(.+?)\\s+(?:for|at)\\s+${AMT}$`, 'i').exec(body))) return spend(m[1], m[3], m[2])
  // “Add 200 for gifts”
  if ((m = new RegExp(`^(?:add|log|record|note|put)\\s+${AMT}\\s+(?:for|on)\\s+(.+?)(?:\\s+${TIMES})?$`, 'i').exec(body)) && !/^(?:the |my )?(?:song|playlist|timer|alarm|reminder|task|water)\b/i.test(m[2])) return spend(undefined, m[1], m[2], count(m[3], m[4]))
  if ((m = new RegExp(`^${S}\\s+(?:have\\s+|has\\s+)?spent\\s+${AMT}$`, 'i').exec(body))) return { kind: 'expense', name: '', amount: money(m[2]).amount, calc: money(m[2]).calc, paidBy: lower(m[1]) === 'we' ? undefined : [real(m[1])], split, date, mine: lower(m[1]) === 'i' || undefined, budget }
  // somebody Bobo has not met
  if ((m = new RegExp(`^(\\p{Lu}[\\p{L}]{0,20})\\s+(?:spent|paid)\\s+${AMT}\\s+(?:on|for)\\s+.+$`, 'u').exec(text)) && !names.has(lower(m[1])) && !/^(?:I|We|The|They|He|She|You|Someone|Everyone|My|Our)$/.test(m[1])) return { kind: 'stranger', name: m[1] }
  return null
}

/** Answers to “who paid, and who shared it?”: “Durai, everyone”, “A paid, for Durai and A”, “everyone”. */
export function readWho(raw: string, c: Ctx, ask: { payer: boolean; share: boolean }, budget?: string): { paidBy?: string[] | 'fund'; split?: string[] | 'everyone' } | null {
  const t = tidy(raw); if (!t || t.length > 120) return null
  const word = (s: string) => readPeople(s.replace(/^(?:it was|it's|that was|paid by|shared by|split (?:equally )?(?:between|among)|for|just|only)\s+/i, '').replace(/\s+(?:did|(?:paid|gave|provided?|give|spent)(?: for it| it)?|shared(?: it)?)$/i, ''), c, budget)
  if (!ask.payer) { const w = word(t); return w && w !== 'fund' ? { split: w } : null }
  if (!ask.share) { const w = word(t); return w && w !== 'everyone' ? { paidBy: w } : null }
  const m = /^(?:paid by\s+)?(.+?)(?:\s+paid(?: it| for it)?)?\s*(?:[,;.]\s*(?:and\s+)?|\s+and\s+(?=(?:it's |it is |it was )?(?:for|shared|split|everyone|everybody|all|only|just)\b)|\s+(?=for\b|shared\b|split\b))(?:it's |it is |it was )?(?:shared by|shared with|split (?:equally )?(?:between|among)|for)?\s*(.+)$/i.exec(t)
  if (m) { const a = word(m[1]), b = word(m[2]); if (a && a !== 'everyone' && b && b !== 'fund') return { paidBy: a, split: b } }
  const w = word(t); if (!w) return null
  return w === 'everyone' ? { split: w } : w === 'fund' || w.length === 1 ? { paidBy: w } : null
}
