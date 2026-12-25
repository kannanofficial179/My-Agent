/** Sums, categories and questions about spreadsheets. Every figure is computed from the cells; nothing is estimated. */
import type { Answer, Doc } from './analyse'
import { headerRow, colName } from './extract/office'
import { amountsIn, cap, keywords, listed, money, sentencesOf, shorten, stem, words } from './facts'
import type { Cell, Sheet, Source } from './types'

interface Row { n: number; cells: Cell[] }
export interface Table { sheet: Sheet; headers: string[]; rows: Row[]; totals: Row[]; amount: number; category: number; cur: string }
const TOTAL = /^(?:grand |sub[- ]?|overall |net )?totals?\b/i
/** A number however it was typed: 1200, "₹1,200", "1,200.50". */
export const toNum = (c: Cell | undefined): number | null => { if (typeof c === 'number') return c; if (typeof c !== 'string') return null; const m = /^\(?-?\s*(?:₹|Rs\.?|INR|\$|USD|€|EUR|£|GBP)?\s*-?(\d[\d,]*(?:\.\d+)?)\)?(?:\/-)?$/i.exec(c.trim()); return m ? +m[1].replace(/,/g, '') * (/^\(|-\s*\d/.test(c.trim()) ? -1 : 1) : null }

export function tableOf(sheet: Sheet): Table | null {
  const h = headerRow(sheet.rows); if (h < 0) return null
  const headers = sheet.rows[h].map((c, i) => (c === null ? colName(i) : String(c)))
  const all = sheet.rows.slice(h + 1).map((cells, i) => ({ n: h + 2 + i, cells })).filter((r) => r.cells.some((c) => c !== null)); if (!all.length) return null
  // "Total" lines are the sheet's own sums: adding them in would count everything twice
  const isTotal = (r: Row) => { const first = r.cells.find((c) => c !== null); return typeof first === 'string' && TOTAL.test(first) }
  const rows = all.filter((r) => !isTotal(r)); const share = (i: number, f: (c: Cell) => boolean) => { const v = rows.map((r) => r.cells[i] ?? null).filter((c) => c !== null); return v.length ? v.filter(f).length / v.length : 0 }
  const numeric = headers.map((_, i) => i).filter((i) => share(i, (c) => toNum(c) !== null) >= 0.7)
  const named = (re: RegExp, from: number[]) => from.find((i) => re.test(headers[i]))
  const amount = named(/\b(?:amount|amt|expen[sc]es?|spent|spend|cost|total|value)\b/i, numeric) ?? named(/price|sum|paid|budget/i, numeric) ?? [...numeric].reverse().find((i) => !/\b(id|no|sl|s\.?no|year|qty|quantity|count|phone|pin|code)\b/i.test(headers[i])) ?? -1
  const text = headers.map((_, i) => i).filter((i) => !numeric.includes(i) && share(i, (c) => typeof c === 'string' && !/^\d{4}-\d\d-\d\d$/.test(c)) >= 0.7)
  const distinct = (i: number) => new Set(rows.map((r) => r.cells[i])).size
  const category = named(/categor|type|department|\bhead\b|group|class/i, text) ?? [...text].filter((i) => distinct(i) < rows.length).sort((a, b) => distinct(a) - distinct(b))[0] ?? text[0] ?? -1
  const sample = rows.map((r) => r.cells[amount]).find((c) => typeof c === 'string')
  return { sheet, headers, rows, totals: all.filter(isTotal), amount, category, cur: amountsIn(`${sample ?? ''}`)[0]?.cur ?? (/₹|\bINR\b|\bRs\b/i.test(headers.join(' ')) ? '₹' : /\$|USD/i.test(headers.join(' ')) ? '$' : /€|EUR/i.test(headers.join(' ')) ? '€' : /£|GBP/i.test(headers.join(' ')) ? '£' : '') }
}
/** The sheet with the most rows that pair a category with an amount. A summary sheet repeats those figures, so it isn't added on top. */
export function mainTable(d: Doc, named = ''): Table | null {
  const all = (d.content.sheets ?? []).map(tableOf).filter((t): t is Table => !!t); const asked = all.find((t) => named.toLowerCase().includes(t.sheet.name.toLowerCase()) && t.sheet.name.length > 2)
  return asked ?? [...all].sort((a, b) => +(b.amount >= 0) - +(a.amount >= 0) || b.rows.length - a.rows.length)[0] ?? null
}

export interface Totals { total: number; counted: number; cats: { name: string; sum: number; rows: number[] }[]; blanks: Row[]; dupes: Row[][]; stated: { value: number; ref: string; ok: boolean }[]; max: Row | null }
export function totals(t: Table): Totals {
  const cats = new Map<string, { name: string; sum: number; rows: number[] }>(); let total = 0; let counted = 0; const blanks: Row[] = []; let max: Row | null = null
  for (const r of t.rows) {
    const v = toNum(r.cells[t.amount]); if (v === null) { blanks.push(r); continue }
    total += v; counted++; if (!max || v > toNum(max.cells[t.amount])!) max = r
    const name = t.category >= 0 ? String(r.cells[t.category] ?? 'No category').trim() : 'All'; const k = name.toLowerCase(); const c = cats.get(k) ?? { name, sum: 0, rows: [] }; c.sum += v; c.rows.push(r.n); cats.set(k, c)
  }
  const seen = new Map<string, Row[]>(); for (const r of t.rows) { const k = JSON.stringify(r.cells.map((c) => (typeof c === 'string' ? c.toLowerCase() : c))); seen.set(k, [...(seen.get(k) ?? []), r]) }
  const stated = t.totals.flatMap((r) => { const v = toNum(r.cells[t.amount]); return v === null || /sub/i.test(String(r.cells.find((c) => c !== null))) ? [] : [{ value: v, ref: `${t.sheet.name}!${colName(t.amount)}${r.n}`, ok: Math.abs(v - total) < 0.005 }] })
  return { total: Math.round(total * 100) / 100, counted, cats: [...cats.values()].map((c) => ({ ...c, sum: Math.round(c.sum * 100) / 100 })).sort((a, b) => b.sum - a.sum), blanks, dupes: [...seen.values()].filter((g) => g.length > 1), stated, max }
}
const rowsRef = (t: Table, n: number[]) => `${t.sheet.name}, row${n.length === 1 ? '' : 's'} ${n.length > 6 ? `${n.slice(0, 5).join(', ')}…${n[n.length - 1]}` : n.join(', ')}`
const rowText = (t: Table, r: Row) => r.cells.map((c, i) => (c === null ? '' : `${t.headers[i]}: ${i === t.amount && toNum(c) !== null ? money(toNum(c)!, t.cur) : c}`)).filter(Boolean).join(', ')
const cat = (t: Table) => (t.category >= 0 ? t.headers[t.category].toLowerCase() : 'group')

export function analyseSheet(d: Doc, question = ''): Answer {
  const t = mainTable(d, question)
  if (!t || t.amount < 0) return { found: false, sources: [], markdown: t ? `**${d.name}** has no column of amounts I can add up. Its columns are ${listed(t.headers)}.` : `I couldn’t find a table with column names in **${d.name}**.` }
  const x = totals(t); const top = x.cats[0]; const share = (n: number) => (x.total ? `${((n / x.total) * 100).toFixed(1)}%` : '–'); const m = (n: number) => money(n, t.cur)
  const sources: Source[] = [{ fileId: d.id, name: d.name, ref: `${t.sheet.name}!${colName(t.amount)}${t.rows[0].n}:${colName(t.amount)}${t.rows[t.rows.length - 1].n}`, quote: `${t.headers[t.amount]} column, ${x.counted} values adding up to ${m(x.total)}` }]
  const lines = [`**Total ${/expen|spen|cost/i.test(`${t.headers[t.amount]} ${d.name} ${question}`) ? 'expenses' : t.headers[t.amount].toLowerCase()}: ${m(x.total)}**, from ${x.counted} entries in “${t.sheet.name}”.`]
  if (x.cats.length > 1) {
    sources.push({ fileId: d.id, name: d.name, ref: rowsRef(t, top.rows), quote: `${top.name}: ${m(top.sum)}` })
    const tie = x.cats.filter((c) => c.sum === top.sum)
    lines.push('', tie.length > 1 ? `Highest ${cat(t)}: a tie between ${listed(tie.map((c) => `**${c.name}**`))} at ${m(top.sum)} each.` : `Highest ${cat(t)}: **${top.name}** with **${m(top.sum)}** (${share(top.sum)} of the total) *(${rowsRef(t, top.rows)})*.`, '', `| ${cap(cat(t))} | Total | Share | Entries |`, '| --- | ---: | ---: | ---: |', ...x.cats.slice(0, 20).map((c) => `| ${c.name} | ${m(c.sum)} | ${share(c.sum)} | ${c.rows.length} |`))
  }
  if (x.max) lines.push('', `Largest single entry: ${rowText(t, x.max)} *(row ${x.max.n})*.`)
  const checks: string[] = []
  for (const s of x.stated) { const f = t.sheet.formulas?.[s.ref.split('!')[1]]; checks.push(s.ok ? `The sheet’s own total at ${s.ref}${f ? ` (=${f})` : ''} matches.` : `The sheet’s own total at ${s.ref}${f ? ` (=${f})` : ''} says ${m(s.value)}, which is ${m(Math.abs(s.value - x.total))} ${s.value > x.total ? 'more' : 'less'} than the entries add up to.`) }
  if (x.blanks.length) checks.push(`${x.blanks.length} row${x.blanks.length === 1 ? ' has' : 's have'} no amount and ${x.blanks.length === 1 ? 'isn’t' : 'aren’t'} counted (${rowsRef(t, x.blanks.map((r) => r.n))}).`)
  if (x.dupes.length) checks.push(`Possible duplicate${x.dupes.length === 1 ? '' : 's'}, counted as they are: ${x.dupes.slice(0, 3).map((g) => `rows ${listed(g.map((r) => String(r.n)))}`).join('; ')}.`)
  const more = (d.content.sheets ?? []).filter((s) => s !== t.sheet && s.rows.length); if (more.length) checks.push(`Other sheet${more.length === 1 ? '' : 's'} in the file: ${listed(more.map((s) => `“${s.name}”`))}.`)
  checks.push(...d.content.warnings); if (checks.length) lines.push('', '**Checks**', '', ...checks.map((c) => `- ${c}`))
  return { found: true, markdown: lines.join('\n'), sources, points: x.cats.map((c) => ({ fileId: d.id, text: `${c.name}: ${m(c.sum)}`, ref: rowsRef(t, c.rows), kind: 'point' })), focus: top ? { fileId: d.id, text: `${top.name}: ${m(top.sum)}`, ref: rowsRef(t, top.rows), kind: 'answer' } : undefined }
}

/** Narrower questions: a named category, an average, the highest or lowest entry, how many rows, duplicates, blanks, a formula. */
export function askSheet(d: Doc, question: string): Answer {
  const q = question.toLowerCase(); const t = mainTable(d, question); if (!t) return analyseSheet(d, question)
  const cell = /\b([A-Z]{1,2}\d{1,5})\b/.exec(question)?.[1]
  if (cell) { const [, l, n] = /^([A-Z]+)(\d+)$/.exec(cell)!; const c = [...l].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1; const v = t.sheet.rows[+n - 1]?.[c]; const f = t.sheet.formulas?.[cell]; return { found: v !== undefined && v !== null, markdown: v === undefined || v === null ? `${cell} in “${t.sheet.name}” is empty.` : `${cell} in “${t.sheet.name}” is **${v}**${f ? `, from the formula \`=${f}\`` : ''}.`, sources: [{ fileId: d.id, name: d.name, ref: `${t.sheet.name}!${cell}`, quote: String(v ?? 'empty') }] } }
  if (/\b(?:what|which|how many|list|show|name)\b.{0,24}\b(?:work)?(?:sheets|tabs)\b/.test(q)) { const all = d.content.sheets ?? []; return { found: all.length > 0, sources: [], markdown: `**${d.name}** has ${all.length} sheet${all.length === 1 ? '' : 's'}:\n\n${all.map((s) => `- ${s.name}: ${Math.max(0, s.rows.length - 1)} rows under ${listed((s.rows[0] ?? []).filter((x) => x !== null && x !== undefined).map(String)) || 'no headings'}`).join('\n')}` } }
  if (/formula/.test(q)) { const all = (d.content.sheets ?? []).flatMap((s) => Object.entries(s.formulas ?? {}).map(([k, f]) => ({ k: `${s.name}!${k}`, f }))); return { found: all.length > 0, sources: [], markdown: all.length ? `**${d.name}** has ${all.length} formula${all.length === 1 ? '' : 's'}:\n\n${all.slice(0, 15).map((x) => `- ${x.k}: \`=${x.f}\``).join('\n')}` : `**${d.name}** has no formulas.` } }
  if (/duplicat/.test(q)) { const g = totals(t).dupes; return { found: true, sources: g.map((r) => ({ fileId: d.id, name: d.name, ref: rowsRef(t, r.map((y) => y.n)), quote: rowText(t, r[0]) })), markdown: g.length ? `Rows that are exactly the same:\n\n${g.slice(0, 10).map((r) => `- Rows ${listed(r.map((y) => String(y.n)))}: ${rowText(t, r[0])}`).join('\n')}` : `No two rows in “${t.sheet.name}” are the same.` } }
  if (/\b(blank|empty|missing)\b/.test(q)) { const gaps = t.rows.map((r) => ({ r, h: t.headers.filter((_, i) => (r.cells[i] ?? null) === null) })).filter((x) => x.h.length); return { found: true, sources: gaps.slice(0, 5).map((x) => ({ fileId: d.id, name: d.name, ref: `${t.sheet.name}, row ${x.r.n}`, quote: rowText(t, x.r) })), markdown: gaps.length ? `Missing values:\n\n${gaps.slice(0, 15).map((x) => `- Row ${x.r.n}: ${listed(x.h)}`).join('\n')}` : `Nothing is missing in “${t.sheet.name}”.` } }
  // values named in the question narrow the rows down: "how much was Travel", "expenses for March"
  let rows = t.rows; const used: string[] = []; const asked = new Set(words(question).map(stem)); const head = new Set(t.headers.flatMap((h) => words(h).map(stem)))
  t.headers.forEach((_, i) => {
    const vals = [...new Set(t.rows.map((r) => r.cells[i]).filter((c): c is string => typeof c === 'string' && c.length > 1))].filter((v) => { const w = words(v).map(stem); return w.length > 0 && w.every((x) => asked.has(x)) && !w.every((x) => head.has(x)) })
    if (vals.length) { rows = rows.filter((r) => vals.includes(r.cells[i] as string)); used.push(...vals) }
  })
  const nums = t.headers.map((h, i) => ({ i, h })).filter(({ i }) => t.rows.some((r) => toNum(r.cells[i]) !== null)); const col = nums.find(({ h, i }) => i !== t.amount && words(h).some((w) => asked.has(stem(w))))?.i ?? t.amount
  const cur = col === t.amount ? t.cur : ''; const vals = rows.map((r) => ({ r, v: toNum(r.cells[col]) })).filter((x): x is { r: Row; v: number } => x.v !== null); const src = (r: Row[]): Source[] => [{ fileId: d.id, name: d.name, ref: rowsRef(t, r.map((x) => x.n)), quote: shorten(r.slice(0, 2).map((x) => rowText(t, x)).join('; '), 200) }]
  const about = used.length ? ` for ${listed(used)}` : ''
  const sum = vals.reduce((a, x) => a + x.v, 0); const name = t.headers[col]
  // "how many units" is about the Units column; "how many entries" is about rows
  if (/how many|number of/.test(q) && col !== t.amount && vals.length) return { found: true, sources: src(vals.map((x) => x.r)), markdown: `${cap(name)}${about}: **${money(sum)}** from ${vals.length} entr${vals.length === 1 ? 'y' : 'ies'} in “${t.sheet.name}”.` }
  if (/how many|count|number of/.test(q)) return { found: true, sources: src(rows), markdown: `There ${rows.length === 1 ? 'is **1** entry' : `are **${rows.length}** entries`}${about} in “${t.sheet.name}”.` }
  if (vals.length && /averag|mean\b/.test(q)) return { found: true, sources: src(rows), markdown: `The average ${name}${about} is **${money(sum / vals.length, cur)}** (${money(sum, cur)} over ${vals.length} entries).` }
  const extreme = /\b(highest|largest|biggest|most|maximum|max|lowest|smallest|least|minimum|min|adhigam|kammi)\b/.exec(q)?.[1]
  if (extreme) {
    const low = /lowest|smallest|least|min|kammi/.test(extreme)
    if (/categor|department|type|head|group/.test(q) && t.amount >= 0) { const c = [...totals(t).cats]; const x = low ? c[c.length - 1] : c[0]; return { found: true, sources: [{ fileId: d.id, name: d.name, ref: rowsRef(t, x.rows), quote: `${x.name}: ${money(x.sum, t.cur)}` }], markdown: `The ${low ? 'lowest' : 'highest'} ${cat(t)} is **${x.name}** with **${money(x.sum, t.cur)}** *(${rowsRef(t, x.rows)})*.` } }
    if (vals.length) { const x = [...vals].sort((a, b) => (low ? a.v - b.v : b.v - a.v))[0]; return { found: true, sources: src([x.r]), markdown: `The ${low ? 'lowest' : 'highest'} ${name}${about} is **${money(x.v, cur)}**: ${rowText(t, x.r)} *(row ${x.r.n})*.` } }
  }
  if (used.length && vals.length) return { found: true, sources: src(rows), focus: { fileId: d.id, text: `${listed(used)}: ${money(sum, cur)}`, ref: rowsRef(t, rows.map((r) => r.n)), kind: 'answer' }, markdown: `${cap(name)}${about}: **${money(sum, cur)}** from ${vals.length} entr${vals.length === 1 ? 'y' : 'ies'}.\n\n${rows.slice(0, 12).map((r) => `- Row ${r.n}: ${rowText(t, r)}`).join('\n')}${rows.length > 12 ? `\n- …and ${rows.length - 12} more` : ''}` }
  if (/total|sum|overall|expens|spen[dt]|analy|categor|summar|breakdown/.test(q)) return analyseSheet(d, question)
  return { found: false, sources: [], markdown: `I couldn’t find that in **${d.name}**. Its columns are ${listed(t.headers)}.` }
}
export function describeSheet(d: Doc): Answer {
  const t = (d.content.sheets ?? []).map((s) => ({ s, t: tableOf(s) })); const main = analyseSheet(d)
  const intro = `**${d.name}** has ${t.length} sheet${t.length === 1 ? '' : 's'}: ${listed(t.map(({ s, t: x }) => `“${s.name}” (${x ? `${x.rows.length} rows; ${listed(x.headers)}` : `${s.rows.length} rows`})`))}.`
  return { ...main, found: true, markdown: main.found ? `${intro}\n\n${main.markdown}` : intro }
}

/** Two spreadsheets side by side: totals and each category. */
export function compareSheets(a: Doc, b: Doc): Answer {
  const ta = mainTable(a), tb = mainTable(b); if (!ta || !tb || ta.amount < 0 || tb.amount < 0) return { found: false, sources: [], markdown: 'I need a table with an amount column in both files to compare them.' }
  const x = totals(ta), y = totals(tb); const names = [...new Map([...x.cats, ...y.cats].map((c) => [c.name.toLowerCase(), c.name])).entries()]; const f = (n?: number) => (n === undefined ? '–' : money(n, ta.cur)); const gap = (p = 0, q = 0) => `${q >= p ? '+' : '−'}${money(Math.abs(q - p), ta.cur)}`
  const rows = names.map(([k, n]) => ({ n, p: x.cats.find((c) => c.name.toLowerCase() === k)?.sum, q: y.cats.find((c) => c.name.toLowerCase() === k)?.sum })).sort((r, s) => Math.abs((s.q ?? 0) - (s.p ?? 0)) - Math.abs((r.q ?? 0) - (r.p ?? 0)))
  return { found: true, sources: [a, b].map((d, i) => ({ fileId: d.id, name: d.name, ref: (i ? tb : ta).sheet.name, quote: `Total ${f((i ? y : x).total)}` })), points: rows.map((r) => ({ fileId: b.id, ref: tb.sheet.name, kind: 'point', text: `${r.n}: ${f(r.p)} in ${a.name}, ${f(r.q)} in ${b.name}` })), markdown: `Total: **${f(x.total)}** in **${a.name}**, **${f(y.total)}** in **${b.name}** (${gap(x.total, y.total)}).\n\n| ${cap(cat(ta))} | ${a.name} | ${b.name} | Difference |\n| --- | ---: | ---: | ---: |\n${rows.slice(0, 25).map((r) => `| ${r.n} | ${f(r.p)} | ${f(r.q)} | ${gap(r.p, r.q)} |`).join('\n')}` }
}

/** What a document says about money next to what the spreadsheet adds up to. Matches are facts; everything else is listed as not comparable. */
export function crossCheck(sheet: Doc, docs: Doc[]): Answer {
  const t = mainTable(sheet); if (!t || t.amount < 0) return { found: false, sources: [], markdown: `**${sheet.name}** has no amounts to compare with.` }
  const x = totals(t); const m = (n: number) => money(n, t.cur); const sources: Source[] = []; const out: string[] = []; const points: NonNullable<Answer['points']> = []
  for (const d of docs) {
    const facts: string[] = []; const open: string[] = []; const named = new Set<string>()
    for (const s of sentencesOf(d.content)) {
      if (s.heading) continue
      for (const a of amountsIn(s.text)) {
        // the words just before an amount (or after it, when nothing is before) say what it is for
        const clause = s.text.slice(Math.max(0, s.text.slice(0, a.at).search(/[^,;|]*$/)), a.at) + s.text.slice(a.at + a.raw.length).split(/[,;|.]/)[0]; const k = new Set(keywords(clause))
        const c = x.cats.find((y) => { const w = keywords(y.name); return w.length > 0 && w.every((v) => k.has(v)) }); const total = !c && /\b(total|overall|budget|entire|whole|expenses|spending)\b/i.test(clause)
        if (!c && !total) { open.push(`“${shorten(s.text, 120)}” *(${s.ref})*`); continue }
        const mine = c ? c.sum : x.total; const gap = mine - a.value; if (c) named.add(c.name); const what = c ? c.name : /budget/i.test(clause) ? 'Budget against actual total' : 'Total'
        const line = `**${what}**: the document says ${money(a.value, a.cur || t.cur)} *(${s.ref})*, the spreadsheet adds up to ${m(mine)}. ${!gap ? 'They match.' : `The spreadsheet is ${m(Math.abs(gap))} ${gap > 0 ? 'higher' : 'lower'}${a.value ? ` (${Math.abs((gap / a.value) * 100).toFixed(1)}%)` : ''}.`}`
        if (facts.includes(line)) continue
        facts.push(line); points.push({ fileId: d.id, text: line.replace(/\*/g, ''), ref: s.ref, kind: 'point' }); sources.push({ fileId: d.id, name: d.name, ref: s.ref, quote: shorten(s.text, 220) })
      }
    }
    const rest = x.cats.filter((c) => !named.has(c.name))
    out.push(`### ${d.name}`, '', facts.length ? `**From the files**\n\n${facts.map((f, i) => `${i + 1}. ${f}`).join('\n')}` : 'This document gives no amount that matches a total or category in the spreadsheet.')
    const cannot = [...(rest.length && facts.length ? [`The document gives no figure for ${listed(rest.slice(0, 8).map((c) => `${c.name} (${m(c.sum)})`))}.`] : []), ...(open.length ? [`Amounts I couldn’t match to the spreadsheet: ${[...new Set(open)].slice(0, 4).join('; ')}.`] : [])]
    if (cannot.length) out.push('', `**What I can’t tell**\n\n${cannot.map((c) => `- ${c}`).join('\n')}`)
    out.push('')
  }
  sources.push({ fileId: sheet.id, name: sheet.name, ref: t.sheet.name, quote: `Total ${m(x.total)} from ${x.counted} entries` })
  return { found: points.length > 0, sources, points, markdown: [`Comparing **${sheet.name}** (total ${m(x.total)}) with ${listed(docs.map((d) => `**${d.name}**`))}:`, '', ...out, 'Reasons for a difference aren’t in the files, so I haven’t guessed any.'].join('\n') }
}
