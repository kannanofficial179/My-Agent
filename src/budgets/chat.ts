import { parseAmount } from './logic'

export interface ParsedItem { name: string; quantity: number; unit?: string; unitPrice: number }
export type BudgetIntent =
  | { kind: 'create'; title?: string; total: number; currency?: string; purpose?: string; members: string[] }
  | { kind: 'addPerson'; name: string; budget?: string }
  | { kind: 'setSelf'; person: string; budget?: string }
  | { kind: 'addCategory'; name: string; planned?: number; budget?: string }
  | { kind: 'pay'; person: string; amount?: number; budget?: string }
  | { kind: 'settle'; from: string; to: string; amount?: number; budget?: string }
  | { kind: 'status'; what: 'pending' | 'unpaid' | 'collected' | 'expenses' | 'summary' | 'paidBy' | 'owedToMe' | 'balances'; category?: string; person?: string; budget?: string }
  | { kind: 'expense'; name: string; amount?: number; items?: ParsedItem[]; category?: string; paidBy?: string[] | 'fund'; split?: string[] | 'everyone'; budget?: string }
  | { kind: 'items'; expense?: string; items: ParsedItem[]; budget?: string }

/** What the parser may look at: the user's own stored budgets, so nothing is guessed and unrelated requests are left alone. */
export interface BudgetCtx { budgets: { title: string; people: string[] }[] }

const CUR: [RegExp, string][] = [[/₹|\brs\.?\s|\binr\b|\brupees?\b/, 'INR'], [/\$|\busd\b|\bdollars?\b/, 'USD'], [/€|\beur\b|\beuros?\b/, 'EUR'], [/£|\bgbp\b|\bpounds?\b/, 'GBP'], [/\baed\b|\bdirhams?\b/, 'AED']]
const AMT = /(?:₹|\$|€|£|rs\.?\s*|inr\s*|usd\s*|eur\s*|gbp\s*|aed\s*)?\s*(\d[\d,]*(?:\.\d+)?\s?k?)\b(?:\s*(?:rupees?|rs|inr|dollars?|usd|euros?|pounds?|aed|dirhams?))?/
const strip = (t: string) => t.trim().replace(/^(?:hey |hi |ok |okay )?bobo[\s,:-]+/i, '').replace(/[?!.]+$/g, '').replace(/\s+/g, ' ').trim()
const money = (t: string): number | undefined => { const m = AMT.exec(t); const v = m ? parseAmount(m[1].replace(/\s/g, '')) : null; return v === null || v === undefined ? undefined : v }
const clean = (s: string) => s.replace(/\b(?:the|my|our|a|an)\b/gi, ' ').replace(/\s+/g, ' ').trim()
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The stored budget whose title appears in the sentence (longest wins). */
function named(t: string, c: BudgetCtx) {
  const hits = c.budgets.filter((b) => b.title.length > 1 && new RegExp(`\\b${esc(b.title.toLowerCase())}\\b`).test(t)); return hits.sort((a, b) => b.title.length - a.title.length)[0]?.title
}
function person(t: string, c: BudgetCtx, via?: string) {
  const pool = c.budgets.filter((b) => !via || b.title === via).flatMap((b) => b.people)
  return [...new Set(pool)].filter((n) => new RegExp(`(^|\\W)${esc(n.toLowerCase())}(\\W|$)`).test(t)).sort((a, b) => b.length - a.length)[0]
}


const UNITS = 'kg|g|gm|l|ltr|litres?|liters?|ml|pcs?|pieces?|plates?|cups?|glasses|glass|bottles?|packs?|packets?|boxes|box|bowls?|dozen|nos?'
const nameList = (t: string) => t.split(/\s*(?:,|&|\band\b)\s*/i).map((x) => x.replace(/^(?:and|with)\s+/i, '').trim()).filter(Boolean)
/** "3 plates of biryani at 120 each, 2 juice at 40" → items. Returns null if any part is not in that shape. */
function parseItems(text: string): ParsedItem[] | null {
  const parts = text.split(/\s*(?:,|\band\b(?=\s+\d))\s*/i).filter(Boolean); const out: ParsedItem[] = []
  for (const part of parts) {
    const m = new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(?:x\\s*)?(?:(${UNITS})\\s+(?:of\\s+)?)?(.+?)\\s+(?:at|@|for|costing)\\s+(.+?)(?:\\s+(?:each|apiece|per \\w+|a (?:piece|plate|cup|kg)))?$`, 'i').exec(part.trim()); if (!m) return null
    const price = money(m[4]); if (price === undefined) return null
    out.push({ name: titleCase(m[3].trim()), quantity: Number(m[1]), unit: m[2]?.toLowerCase(), unitPrice: price })
  }
  return out.length ? out : null
}
/** Answers to a question Bobo asked while recording an expense: an amount, or who paid. */
export function parseExpenseReply(raw: string, ask: 'amount' | 'payer', people: string[]): { amount?: number; paidBy?: string[] | 'fund' } | null {
  const t = strip(raw).toLowerCase(); if (!t || t.length > 120) return null
  if (ask === 'amount') { const a = money(t); return a !== undefined && /^(?:it was |it'?s |about |around )?(?:[₹$€£]|rs\.?\s*)?[\d,.]+\s?k?(?:\s*(?:rupees?|rs|inr|dollars?|usd|euros?|pounds?))?$/.test(t) ? { amount: a } : null }
  if (/^(?:the )?(?:shared |common )?(?:fund|pool|kitty|common budget)$/.test(t)) return { paidBy: 'fund' }
  const hits = people.filter((n) => new RegExp(`(^|\\W)${esc(n.toLowerCase())}(\\W|$)`).test(t)); if (hits.length) return { paidBy: hits }
  return /^(?:me|i|myself|i did)$/.test(t) ? { paidBy: ['me'] } : null
}

export function parseBudget(raw: string, c: BudgetCtx): BudgetIntent | null {
  const text = strip(raw); const t = text.toLowerCase()
  if (!t || t.length > 200) return null
  // create: needs the word "budget", a creating verb and an amount
  if (/^(?:please )?(?:create|make|start|set up|setup|open|new|add)\b/.test(t) && /\bbudget\b/.test(t) && !/\b(?:expense|payment)\b/.test(t) && !/^add .+ to\b/.test(t)) {
    const total = money(t); if (total === undefined) return null
    const currency = CUR.find(([re]) => re.test(t))?.[1]
    const call = /\b(?:called|named|titled)\s+(.+?)(?=\s+(?:for|with|of|worth|total)\b|$)/.exec(text)?.[1]
    const forWhat = /\bbudget\s+for\s+(?!\W*[\d₹$€£])(.+?)(?=\s+(?:of|worth|total|with|for)\b|$)/i.exec(text)?.[1]
    const members = /\bwith\s+(.+?)$/i.exec(text)?.[1]?.split(/\s*(?:,|&|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean) ?? []
    const title = call ?? (forWhat && !AMT.test(forWhat) ? clean(forWhat) : undefined)
    return { kind: 'create', title: title ? titleCase(title) : undefined, total, currency, members }
  }
  if (!c.budgets.length) return null
  const via = named(t, c)
  const people = [...new Set(c.budgets.filter((b) => !via || b.title === via).flatMap((b) => b.people))]
  const findPeople = (str: string) => people.filter((n) => new RegExp(`(^|\\W)${esc(n.toLowerCase())}(\\W|$)`).test(str.toLowerCase()))
  const whoList = (str: string): string[] | 'fund' | 'everyone' | undefined => {
    const x = str.trim().replace(/[.,]+$/, ''), l = x.toLowerCase()
    if (/^(?:the )?(?:shared |common )?(?:fund|pool|kitty|common budget)$/.test(l)) return 'fund'
    if (/^(?:everyone|everybody|all|all of us|all of them|us)$/.test(l)) return 'everyone'
    if (/^(?:me|myself|i)$/.test(l)) return ['me']
    const names = nameList(x).map((n) => (/^(?:me|myself|i)$/i.test(n) ? 'me' : people.find((p) => p.toLowerCase() === n.toLowerCase()) ?? n)); return names.length ? names : undefined
  }
  // "I am Ann"
  const self = /^(?:i am|i'm|im|my name is)\s+(.+?)(?:\s+(?:in|on|for)\s+(?:the\s+)?(.+?)(?:\s+budget)?)?$/i.exec(text)
  if (self) { const hit = findPeople(self[1]); if (hit.length === 1) return { kind: 'setSelf', person: hit[0], budget: via } }
  // "add a Gifts category", "add a Food category with 5000 to the Alpha budget"
  const cat = /^(?:please )?(?:add|create|make)\s+(?:a |an |the |new )*(.+?)\s+category(?:\s+(?:to|in|for)\s+(.+?))?(?:\s+(?:with|of|planned|for|at)\s+(.+))?$/i.exec(text)
  if (cat && !/\bexpense\b/i.test(cat[1])) { const planned = cat[3] ? money(cat[3]) : undefined; return { kind: 'addCategory', name: titleCase(cat[1].trim()), planned, budget: via ?? named((cat[2] ?? '').toLowerCase(), c) } }
  // "add 3 plates of biryani at 120 each and 2 juice at 40 to the lunch expense"
  if (/^(?:please )?add\s+\d/i.test(text)) {
    const body = text.replace(/^(?:please )?add\s+/i, ''); const at = Math.max(body.toLowerCase().lastIndexOf(' to '), body.toLowerCase().lastIndexOf(' in '), body.toLowerCase().lastIndexOf(' on '))
    const itemText = at > 0 ? body.slice(0, at) : body, target = at > 0 ? body.slice(at + 4).replace(/\s+expense$/i, '').replace(/^(?:the|my)\s+/i, '').trim() : undefined
    const items = parseItems(itemText) ?? (at > 0 ? parseItems(body) : null); if (items && !/\bbudget\b$/i.test(target ?? '')) return { kind: 'items', items, expense: target || undefined, budget: via }
  }
  // reimbursements: "Ben paid me back 500", "I paid Ben back 300", "Ben reimbursed Ann 500", "record a reimbursement of 500 from Ben to Ann"
  if (/\b(?:back|reimburs\w*|repaid|repay|settled?|settlement|returned)\b/.test(t) && !/\b(?:expense|budget left|how much)\b/.test(t)) {
    const amount = money(t.replace(/\b(?:i|me)\b/g, ' ').replace(new RegExp(people.map((n) => esc(n.toLowerCase())).join('|') || '$^', 'g'), ' '))
    const found = [...people.map((n) => ({ n, i: t.search(new RegExp(`(^|\\W)${esc(n.toLowerCase())}(\\W|$)`)) })), { n: 'me', i: t.search(/\b(?:me|myself)\b/) }, { n: 'me', i: t.search(/(^|\s)i(\s|$)/) }].filter((x) => x.i >= 0).sort((a, b) => a.i - b.i)
    const uniq = found.filter((x, i) => found.findIndex((y) => y.n === x.n) === i)
    if (uniq.length === 2) return { kind: 'settle', from: uniq[0].n, to: uniq[1].n, amount, budget: via }
  }
  // who owes whom, and who owes me
  if (/\bwho (?:all )?owes? me\b|\bhow much (?:do|does) (?:everyone|everybody|anyone|they|people) owe me\b|\b(?:money|amount) owed to me\b|\bowe me (?:money|anything)\b/.test(t)) return { kind: 'status', what: 'owedToMe', budget: via }
  if (/\bhow much (?:does|do) (?:each|every|everyone|everybody)\b.*\bowe\b|\bwho owes whom\b|\bwho owes (?:what|how much)\b|\b(?:show|list|what are) (?:the |all )?(?:balances|settlements?|dues)\b|\bsettle(?:ment)? (?:up|summary|suggestions?)\b/.test(t)) return { kind: 'status', what: 'balances', budget: via }
  // expenses paid by a person
  const pb = /\bpaid by (.+)$/.exec(t); const pb2 = /^what (?:did|has|have) (.+?) (?:pay|paid|spend|spent)(?: for| on)?$/.exec(t)
  if ((pb && /^(?:show|list|what|which|all|get|display)\b/.test(t) && /\bexpenses?|payments?|bills?\b/.test(t)) || pb2) { const n = findPeople(pb?.[1] ?? pb2![1])[0] ?? (/\b(?:me|i)\b/.test(pb?.[1] ?? pb2![1]) ? 'me' : undefined); if (n) return { kind: 'status', what: 'paidBy', person: n, budget: via } }
  // "add a hotel expense of 3000 paid by Ann split among everyone", "add a lunch expense with 2 biryani at 120"
  const ex = /^(?:please )?(?:add|log|record|create)\s+(?:an? |the |new )*(.+?)\s+expense\b\s*(.*)$/i.exec(text)
  const ex2 = !ex ? /^(?:please )?(?:add|log|record)(?: an?)? expense[:\s]+(.+)$/i.exec(text) : null
  if ((ex && !/\bcategory\b/i.test(ex[1])) || ex2) {
    let name = ex ? ex[1] : '', rest = ex ? ex[2] : ex2![1]
    const grab = (re: RegExp) => { const m = re.exec(rest); if (m) rest = rest.replace(m[0], ' '); return m?.[1]?.trim() }
    const paid = grab(/\bpaid by\s+(.+?)(?=\s+(?:split|shared?|between|among|in|under|for the|with)\b|$)/i), spl = grab(/\b(?:split|shared?)(?:\s+equally)?\s+(?:between|among|with|by)\s+(.+?)(?=\s+(?:paid|in|under)\b|$)/i), cat2 = grab(/\b(?:in|under)\s+(?:the\s+)?(.+?)\s+category\b/i)
    const withItems = /\bwith\s+(\d.+)$/i.exec(rest); let items: ParsedItem[] | undefined
    if (withItems) { const it = parseItems(withItems[1].replace(/\s+(?:in|under)\s+.+$/i, '')); if (it) { items = it; rest = rest.replace(withItems[0], ' ') } }
    const amount = items ? undefined : money(rest.replace(via ? new RegExp(esc(via.toLowerCase()), 'ig') : /$^/, ' '))
    if (!name) { name = rest.replace(AMT, ' ').replace(/\b(?:of|for|worth|to|in|on)\b/gi, ' ').replace(/\s+/g, ' ').trim() }
    name = name.replace(AMT, ' ').replace(/\s+/g, ' ').trim()
    if (name) return { kind: 'expense', name: titleCase(name), amount, items, category: cat2 ? titleCase(cat2) : undefined, paidBy: paid ? whoList(paid) as string[] | 'fund' | undefined : undefined, split: spl ? whoList(spl) as string[] | 'everyone' | undefined : undefined, budget: via }
  }
  // "add Ann to the groceries budget"
  const add = /^(?:please )?add (.+?) to (.+)$/.exec(text)
  if (add && (/\bbudget\b|\bfund\b|\bgroup\b/i.test(add[2]) || named(add[2].toLowerCase(), c)) && !/\bexpense\b/i.test(add[1])) return { kind: 'addPerson', name: titleCase(add[1].replace(/[,]+$/, '').trim()), budget: named(add[2].toLowerCase(), c) }
  // payments: "Ann paid 500", "mark Ann paid", "record a payment of 500 from Ann"
  const who = person(t, c, via)
  if (who && /\bpaid\b|\bpayment\b|\bpays\b/.test(t) && !/\b(?:who|hasn'?t|haven'?t|not|yet|didn'?t)\b/.test(t)) {
    const amount = money(t.replace(new RegExp(esc(who.toLowerCase()), 'g'), ''))
    // without an amount it only counts when it plainly says "everything": "mark Ann as paid", "Ann paid in full"
    const whole = /^(?:mark|set|tick)\s+.+?\s+(?:as\s+)?paid(?:\s+(?:in full|everything))?(?:\s+(?:in|on|for)\s+.+)?$/.test(t) || /\bpaid (?:in full|everything|all|the full amount)\b/.test(t)
    if (amount !== undefined || whole) return { kind: 'pay', person: who, amount, budget: via }
    return null
  }
  // who still owes
  if (/\b(?:who|people|members|participants|persons)\b.*\b(?:hasn'?t|haven'?t|have not|has not|didn'?t|not yet|yet to|still (?:owes?|to))\b.*\bpa(?:id|y)\b|\bwho (?:still )?owes\b|\bwho (?:is|are) (?:yet to pay|pending|unpaid)\b|\b(?:unpaid|pending) (?:people|members|participants|payments?)\b/.test(t)) return { kind: 'status', what: 'unpaid', budget: via }
  if (/\bhow much\b.*\b(?:pending|outstanding|due|unpaid|left to (?:collect|pay)|still (?:owed|to be (?:paid|collected)))\b|^(?:what(?:'s| is) )?(?:the )?(?:total )?pending(?: amount| balance)?$/.test(t)) return { kind: 'status', what: 'pending', budget: via }
  if (/\bhow much\b.*\b(?:collected|received|contributed)\b|\btotal collected\b/.test(t)) return { kind: 'status', what: 'collected', budget: via }
  // expenses: queries first, then adding
  const there = /\b(?:there|in (?:that|this) category|on (?:that|this))$/.test(t) && /\b(?:spent?|spending|expenses?|how much)\b/.test(t)
  if (there) return { kind: 'status', what: 'expenses', category: '@focus', budget: via }
  const bycat = /^(?:show|list|what(?:'s| is| are)|see|view|display)\s+(?:me )?(?:my |our |the |all )*(?!total\b|all\b)([a-z][\w &-]*?)\s+(?:spending|expenses|costs?|spend)$/.exec(t)
  if (bycat && !/\b(?:my|our|the|all|total|budget|every|each)\b/.test(bycat[1])) return { kind: 'status', what: 'expenses', category: clean(bycat[1]), budget: via }
  const spent = /\bhow much (?:did|have|has|do) (?:we|i|they|everyone) (?:spent|spend)(?: on (.+))?$/.exec(t)
  if (spent) return { kind: 'status', what: 'expenses', category: spent[1] ? clean(spent[1].replace(/\b(?:in|from|for)\b.*$/, '').replace(via ? new RegExp(esc(via.toLowerCase()), 'g') : /$^/, '')) || undefined : undefined, budget: via }
  if (/\b(?:total|all)\b.*\b(?:expenses?|spending|spent)\b|\b(?:show|list|what(?:'s| are| is)) (?:my |our |the )?(?:total )?(?:budget )?expenses\b/.test(t)) return { kind: 'status', what: 'expenses', budget: via }
  if (/\bbudget\b.*\b(?:left|remaining|balance|status|summary)\b|\b(?:budget (?:left|remaining|balance|status|summary))\b|\bhow'?s (?:my|the|our) .*budget\b|\bhow much (?:is )?(?:left|remaining)\b.*\bbudget\b/.test(t) || (via && /\b(?:summary|status|balance|left|remaining)\b/.test(t))) return { kind: 'status', what: 'summary', budget: via }
  const sp = /^(?:i |we )?(?:spent|paid)\s+(.+?)\s+(?:on|for)\s+(.+?)(?:\s+(?:in|from|under)\s+.+)?$/.exec(text)
  if (sp && money(sp[1]) !== undefined && /\bbudget\b/.test(t)) return { kind: 'expense', name: titleCase(clean(sp[2].replace(/\bbudget\b.*$/i, ''))) || 'Expense', amount: money(sp[1])!, category: undefined, budget: via }
  return null
}
