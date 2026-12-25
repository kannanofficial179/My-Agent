/**
 * Reads meaning out of an extracted file with rules, on this device: summaries, deadlines, who is responsible, questions
 * and comparisons. Every line it returns is a sentence from the file or a fact computed from one, with the place it came from.
 */
import type { Content, Source } from './types'
import { amountsIn, cap, datesIn, daysBetween, easier, fromToday, keywords, listed, longDate, money, numbersIn, responsibleIn, sentencesOf, shorten, stem, words, type Sent } from './facts'

export interface Doc { id: string; name: string; content: Content }
/** Something an answer pointed at, so "that deadline" or "the second point" can be followed up. */
export interface Focus { fileId: string; text: string; ref: string; kind: 'deadline' | 'point' | 'answer'; date?: string }
export interface Answer { markdown: string; sources: Source[]; focus?: Focus; points?: Focus[]; /** False when the file doesn't hold an answer. */ found: boolean }

const src = (d: Doc, s: { ref: string; text: string }): Source => ({ fileId: d.id, name: d.name, ref: s.ref, quote: shorten(s.text, 220) })
const point = (d: Doc, s: { ref: string; text: string }, kind: Focus['kind'] = 'point', date?: string): Focus => ({ fileId: d.id, text: shorten(s.text, 600), ref: s.ref, kind, ...(date ? { date } : {}) })
const cite = (ref: string) => ` *(${ref})*`
export const nothingIn = (d: Doc): Answer => ({ found: false, sources: [], markdown: `I couldn’t find any readable text in **${d.name}**${d.content.warnings.length ? `: ${d.content.warnings[0].charAt(0).toLowerCase()}${d.content.warnings[0].slice(1)}` : '.'}` })

const CUE = /\b(must|important|key|critical|main|goal|objective|aim|purpose|deadline|due|total|budget|risk|conclu\w+|recommend\w*|decid\w+|require[sd]?|result|increase[sd]?|decrease[sd]?|approved?|responsible|complete[sd]?|deliver\w*|final|milestone|scope|penalt\w+)\b/gi

/** The sentences that carry most of the file's own vocabulary, plus facts and cue words, back in reading order. */
export function keySentences(c: Content, n: number): Sent[] {
  const all = sentencesOf(c); const body = all.filter((s) => !s.heading && words(s.text).length >= 4); if (body.length <= n) return body
  const freq = new Map<string, number>(); for (const s of body) for (const w of new Set(keywords(s.text))) freq.set(w, (freq.get(w) ?? 0) + 1)
  const scored = body.map((s, i) => {
    const k = keywords(s.text); const weight = k.reduce((t, w) => t + Math.log(1 + (freq.get(w) ?? 0)), 0) / Math.sqrt(k.length + 3)
    const facts = datesIn(s.text).length * 0.8 + amountsIn(s.text).length * 0.8 + (responsibleIn(s.text) ? 0.7 : 0) + Math.min(3, s.text.match(CUE)?.length ?? 0) * 0.5
    return { s, score: weight + facts + (i === 0 ? 1 : 0) - (s.text.length > 400 ? 1 : 0) }
  }).sort((a, b) => b.score - a.score)
  const chosen: Sent[] = []; const per = new Map<string, number>()
  for (const { s } of scored) {
    if (chosen.length >= n) break
    const sec = s.section ?? s.ref; if ((per.get(sec) ?? 0) >= Math.max(2, Math.ceil(n / 3))) continue                    // one busy section must not crowd out the rest
    if (chosen.some((c2) => overlap(c2.text, s.text) > 0.7)) continue
    chosen.push(s); per.set(sec, (per.get(sec) ?? 0) + 1)
  }
  return chosen.sort((a, b) => a.i - b.i)
}

export const titleOf = (c: Content) => c.blocks.find((b) => b.kind === 'heading')?.text
export function summarise(d: Doc, n = 6): Answer {
  // a sign or a receipt is short: every line that was read is worth more than a choice of them
  const seen = d.content.ocr && !d.content.pages ? d.content.blocks : []
  if (seen.length && seen.length <= 30) { const all = sentencesOf(d.content); return { found: true, markdown: [`The text I can read in **${d.name}**:`, '', ...seen.map((b) => `- ${b.text}`), ...(d.content.warnings.length ? ['', ...d.content.warnings.map((w) => `> ${w}`)] : [])].join('\n'), sources: seen.slice(0, 8).map((b) => ({ fileId: d.id, name: d.name, ref: b.ref, quote: b.text })), points: all.map((s) => point(d, s)), focus: all[0] && point(d, all[0]) } }
  const picks = keySentences(d.content, n); if (!picks.length) return nothingIn(d)
  const c = d.content; const title = titleOf(c); const size = c.pages ? `${c.pages} ${/^slide/.test(c.blocks[0]?.ref ?? '') ? 'slide' : 'page'}${c.pages === 1 ? '' : 's'}` : `about ${words(c.blocks.map((b) => b.text).join(' ')).length} words`
  const lines = [`**${d.name}**${title ? ` is titled “${title}”` : ''} (${size}). The important points:`, '', ...picks.map((s, i) => `${i + 1}. ${s.text}${cite(s.ref)}`)]
  const dl = deadlines(c); if (dl.length) lines.push('', `**Main deadline:** ${longDate(dl[0].date)}${cite(dl[0].s.ref)}`)
  if (c.warnings.length) lines.push('', ...c.warnings.map((w) => `> ${w}`))
  return { found: true, markdown: lines.join('\n'), sources: picks.map((s) => src(d, s)), points: picks.map((s) => point(d, s)), focus: point(d, picks[0]) }
}

// ---------------------------------------------------------------- deadlines and dates
export interface Deadline { s: Sent; date: string; raw: string; rank: number; stated: boolean }
/** Dates that something is due by, most important first. `stated` is true when the file itself calls it important or final. */
export function deadlines(c: Content): Deadline[] {
  const out: Deadline[] = []; const all = sentencesOf(c)
  for (const s of all) for (const d of datesIn(s.text)) {
    const near = s.text.slice(Math.max(0, d.at - 90), d.at + d.raw.length + 60)
    let rank = 0
    if (/\bdeadline\b|\bdue\b|no later than|last date|must be|on or before|not later/i.test(near)) rank += 4
    if (/\b(?:by|before|until|complet\w+|submit\w*|deliver\w*|finish\w*|hand(?:ed)? over|go[- ]live|launch\w*)\b/i.test(near)) rank += 2
    if (/deadline|milestone|timeline|schedule|due/i.test(s.section ?? '')) rank += 1
    const stated = /most important|critical|\bfinal\b|\bkey deadline|main deadline|hard deadline/i.test(near); if (stated && rank) rank += 3
    if (/\b(?:start\w*|began|begins?|kick[- ]?off|dated|prepared on|report date|created|published|issued|approved on|held on)\b/i.test(s.text.slice(Math.max(0, d.at - 40), d.at))) rank -= 4
    if (rank >= 2) out.push({ s, date: d.iso, raw: d.raw, rank, stated })
  }
  return out.sort((a, b) => b.rank - a.rank || (a.date < b.date ? 1 : -1))
}
export function answerDeadline(d: Doc, now = new Date()): Answer {
  const all = deadlines(d.content)
  if (!all.length) { const any = allDates(d); return any.found ? { ...any, markdown: `**${d.name}** doesn’t call any date a deadline. These are the dates in it:\n\n${any.markdown.split('\n\n').slice(1).join('\n\n')}` } : { found: false, sources: [], markdown: `I couldn’t find a deadline or any date in **${d.name}**.` } }
  const top = all[0]; const away = fromToday(top.date, now); const others = all.slice(1).filter((x, i, a) => x.date !== top.date && a.findIndex((y) => y.date === x.date) === i)
  const lines = [`The ${all.length > 1 ? 'most important ' : ''}deadline in **${d.name}** is **${longDate(top.date)}**${away ? ` (${away})` : ''}.`, '', `> ${top.s.text}${cite(top.s.ref)}`]
  if (others.length) lines.push('', `${top.stated ? 'Other' : 'The document doesn’t rank its deadlines, so I picked the one with the strongest wording. Other'} deadline${others.length === 1 ? '' : 's'}: ${listed(others.slice(0, 5).map((x) => `${longDate(x.date)}${cite(x.s.ref)}`))}.`)
  return { found: true, markdown: lines.join('\n'), sources: [top, ...others.slice(0, 5)].map((x) => src(d, x.s)), focus: point(d, top.s, 'deadline', top.date), points: [top, ...others.slice(0, 5)].map((x) => point(d, x.s, 'deadline', x.date)) }
}
export function allDates(d: Doc): Answer {
  const hits = sentencesOf(d.content).flatMap((s) => datesIn(s.text).map((x) => ({ s, x }))).filter((h, i, a) => a.findIndex((y) => y.x.iso === h.x.iso && y.s.i === h.s.i) === i).slice(0, 20)
  if (!hits.length) return { found: false, sources: [], markdown: `I couldn’t find any dates in **${d.name}**.` }
  return { found: true, sources: hits.map((h) => src(d, h.s)), points: hits.map((h) => point(d, h.s, 'deadline', h.x.iso)), focus: point(d, hits[0].s, 'deadline', hits[0].x.iso), markdown: `Dates in **${d.name}**:\n\n${hits.map((h, i) => `${i + 1}. **${longDate(h.x.iso)}**: ${shorten(h.s.text, 160)}${cite(h.s.ref)}`).join('\n')}` }
}

/** "Explain that in simple English": the same facts in shorter words, and what they mean in practice. */
export function explain(d: Doc, f: Focus, now = new Date()): Answer {
  const all = sentencesOf(d.content); const here = all.find((s) => f.text.startsWith(s.text.slice(0, 80)) && s.ref === f.ref); const near = here ? all.filter((s) => !s.heading && s.i !== here.i && Math.abs(s.i - here.i) <= 3 && s.section === here.section) : []
  const lines: string[] = []; const used = here ? [here] : []
  if (f.kind === 'deadline' && f.date) {
    const away = fromToday(f.date, now); const late = daysBetween(f.date, new Date(now).toISOString().slice(0, 10)) > 0
    lines.push(`In simple words: **${longDate(f.date)} is the last day** for this${away ? `, which ${late ? 'was' : 'is'} ${away}` : ''}.`, '', `- What has to happen: ${easier(f.text)}${cite(f.ref)}`)
  } else lines.push(`In simple words: ${easier(f.text)}${cite(f.ref)}`, '')
  const who = responsibleIn(f.text) ? here : near.find((s) => responsibleIn(s.text)); if (who) { lines.push(`- Who does it: ${responsibleIn(who.text)}${cite(who.ref)}`); used.push(who) }
  const risk = near.find((s) => /\b(penalt\w+|delay\w*|otherwise|late|miss(?:ed|ing)?|fail\w*|extension|consequence)\b/i.test(s.text) && s !== who); if (risk) { lines.push(`- If it slips: ${easier(risk.text)}${cite(risk.ref)}`); used.push(risk) }
  if (f.kind === 'deadline' && !risk) lines.push('- The document doesn’t say here what happens if it is missed.')
  return { found: true, markdown: lines.join('\n'), sources: used.length ? used.map((s) => src(d, s)) : [src(d, f)], focus: f }
}

export function answerWho(d: Doc, f?: Focus): Answer | null {
  const all = sentencesOf(d.content); const target = new Set(keywords(f?.text ?? '')); const at = f ? all.find((s) => f.text.startsWith(s.text.slice(0, 80)))?.i : undefined
  const hits = all.map((s) => ({ s, who: responsibleIn(s.text) })).filter((x) => x.who).map((x) => ({ ...x, score: keywords(x.s.text).filter((w) => target.has(w)).length * 1.5 + (at !== undefined ? Math.max(0, 4 - Math.abs(x.s.i - at)) : 0) + (x.s.i === at ? 4 : 0) })).sort((a, b) => b.score - a.score || a.s.i - b.s.i)
  if (!hits.length) return null
  const top = hits[0]; const rest = hits.slice(1).filter((h) => h.who !== top.who)
  return { found: true, markdown: `**${cap(top.who!)}**, according to **${d.name}**:\n\n> ${top.s.text}${cite(top.s.ref)}${rest.length ? `\n\nAlso named as responsible for other parts: ${listed(rest.slice(0, 4).map((h) => `${h.who}${cite(h.s.ref)}`))}.` : ''}`, sources: [top, ...rest.slice(0, 4)].map((h) => src(d, h.s)), focus: point(d, top.s, 'answer') }
}

// ---------------------------------------------------------------- free questions
const SAME = ['deadline due last', 'responsible owner lead charge assign manager', 'cost budget amount price expens spend spent total fund money', 'risk issu problem concern challeng', 'goal objectiv aim purpos', 'start begin commenc kick', 'end finish complet close', 'phone mobil contact', 'team member staff people', 'place location venu site address', 'chang updat revis modif', 'recommend suggest advic', 'result outcom find'].map((g) => g.split(' ').map(stem))
export interface Hit { d: Doc; s: Sent; score: number }
export function search(docs: Doc[], question: string): Hit[] {
  const q = keywords(question); if (!q.length) return []
  const rows = docs.flatMap((d) => sentencesOf(d.content).filter((s) => !s.heading).map((s) => ({ d, s, k: new Set(keywords(s.text)), h: new Set(keywords(s.section ?? '')) })))
  const df = (w: string) => rows.reduce((n, r) => n + (r.k.has(w) ? 1 : 0), 0); const weight = new Map(q.map((w) => [w, Math.log(1 + rows.length / (1 + df(w)))]))
  const top = [...weight.values()].reduce((a, b) => a + b, 0) || 1; const lower = question.toLowerCase()
  return rows.map((r) => {
    let got = 0
    for (const w of q) { const v = weight.get(w)!; if (r.k.has(w)) got += v; else if (SAME.some((g) => g.includes(w) && g.some((x) => r.k.has(x)))) got += v * 0.6; else if (r.h.has(w)) got += v * 0.5 }
    let score = got / top
    if (score > 0) { if (/\bwho\b|yaar/.test(lower) && responsibleIn(r.s.text)) score += 0.25; if (/\bwhen\b|\bdate|eppo/.test(lower) && datesIn(r.s.text).length) score += 0.25; if (/how much|how many|\bcost|\bamount|evlo|evvalavu/.test(lower) && (amountsIn(r.s.text).length || numbersIn(r.s.text).length)) score += 0.2 }
    return { d: r.d, s: r.s, score }
  }).filter((h) => h.score > 0).sort((a, b) => b.score - a.score)
}
/** The best-matching sentences, or an honest "not in there". `sure` is the score below which nothing is claimed. */
export function answer(docs: Doc[], question: string, sure = 0.45): Answer {
  const hits = search(docs, question); const names = listed(docs.map((d) => `**${d.name}**`))
  if (!hits.length || hits[0].score < sure) return { found: false, sources: hits.slice(0, 2).map((h) => src(h.d, h.s)), markdown: `I couldn’t find that in ${names}.${hits[0] && hits[0].score > 0.25 ? ` The closest thing it says is:\n\n> ${hits[0].s.text}${cite(hits[0].s.ref)}` : ''}` }
  const best = hits.filter((h) => h.score >= hits[0].score * 0.82).slice(0, 4)
  return { found: true, sources: best.map((h) => src(h.d, h.s)), focus: point(best[0].d, best[0].s, 'answer'), points: best.map((h) => point(h.d, h.s)), markdown: `${docs.length > 1 && new Set(best.map((h) => h.d.id)).size === 1 ? `**${best[0].d.name}** says` : `${names} say${docs.length > 1 ? '' : 's'}`}:\n\n${best.map((h) => `> ${h.s.text}${cite(docs.length > 1 ? `${h.d.name}, ${h.s.ref}` : h.s.ref)}`).join('\n>\n')}` }
}

// ---------------------------------------------------------------- comparing two documents
export interface Side { fileId: string; name: string; text: string; ref: string }
export interface Diff { n: number; kind: 'changed' | 'added' | 'removed'; what: string; a?: Side; b?: Side; /** The values that differ, in order. */ values?: { from: string; to: string }[] }

const bare = (t: string) => { let s = t; for (const x of [...datesIn(t), ...amountsIn(t)].sort((p, q) => q.at - p.at)) s = s.slice(0, x.at) + ' ' + s.slice(x.at + x.raw.length); return words(s.replace(/\d[\d,.]*/g, ' ')).map(stem) }
function overlap(a: string, b: string) { const x = new Set(bare(a)), y = new Set(bare(b)); if (!x.size || !y.size) return 0; let n = 0; for (const w of x) if (y.has(w)) n++; return (2 * n) / (x.size + y.size) }
const label = (t: string) => /^([^.:|]{2,40})(?::\s| \| )/.exec(t)?.[1].trim()
const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, '')

function valuesOf(a: string, b: string): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = []
  const pair = <T extends { raw: string }>(x: T[], y: T[], eq: (p: T, q: T) => boolean) => { const l = x.filter((p) => !y.some((q) => eq(p, q))), r = y.filter((q) => !x.some((p) => eq(p, q))); for (let i = 0; i < Math.min(l.length, r.length); i++) out.push({ from: l[i].raw, to: r[i].raw }) }
  pair(datesIn(a), datesIn(b), (p, q) => p.iso === q.iso); pair(amountsIn(a), amountsIn(b), (p, q) => p.value === q.value && p.cur === q.cur); pair(numbersIn(a), numbersIn(b), (p, q) => p.raw.replace(/[ ,]/g, '') === q.raw.replace(/[ ,]/g, ''))
  const p = responsibleIn(a), q = responsibleIn(b); if (p && q && p !== q) out.push({ from: p, to: q })
  return out
}
/** Pairs up matching sentences, then reports what differs: changed wording or values, and what only one side has. */
export function compare(a: Doc, b: Doc): Diff[] {
  const pick = (d: Doc) => sentencesOf(d.content).filter((s) => !s.heading && words(s.text).length >= 2)
  const A = pick(a), B = pick(b); const pairs: { x: Sent; y: Sent; v: number }[] = []
  for (const x of A) for (const y of B) {
    const la = label(x.text), lb = label(y.text)
    const v = la && lb && stem(la) === stem(lb) ? 1.2 : overlap(x.text, y.text) + (x.section && y.section && same(x.section, y.section) ? 0.12 : 0) + (same(x.text, y.text) ? 0.5 : 0)
    if (v >= 0.55) pairs.push({ x, y, v })
  }
  pairs.sort((p, q) => q.v - p.v || Math.abs(p.x.i - p.y.i) - Math.abs(q.x.i - q.y.i))
  const ma = new Map<number, Sent>(); const mb = new Set<number>()
  for (const p of pairs) if (!ma.has(p.x.i) && !mb.has(p.y.i)) { ma.set(p.x.i, p.y); mb.add(p.y.i) }
  const side = (d: Doc, s: Sent): Side => ({ fileId: d.id, name: d.name, text: shorten(s.text, 400), ref: s.ref })
  const what = (s: Sent) => label(s.text) ?? s.section ?? shorten(s.text, 40)
  const out: Omit<Diff, 'n'>[] = []
  for (const x of A) { const y = ma.get(x.i); if (y && !same(x.text, y.text)) { const values = valuesOf(x.text, y.text); out.push({ kind: 'changed', what: what(x), a: side(a, x), b: side(b, y), ...(values.length ? { values } : {}) }) } }
  // changed facts matter more than changed wording
  out.sort((p, q) => +!!q.values - +!!p.values)
  for (const y of B) if (!mb.has(y.i)) out.push({ kind: 'added', what: what(y), b: side(b, y) })
  for (const x of A) if (!ma.has(x.i)) out.push({ kind: 'removed', what: what(x), a: side(a, x) })
  return out.map((d, i) => ({ ...d, n: i + 1 }))
}
const change = (d: Diff) => (d.values?.length ? d.values.map((v) => `**${v.from}** → **${v.to}**`).join(', ') : '')
export function diffLine(d: Diff): string {
  if (d.kind === 'added') return `**Added** (${d.what}): ${d.b!.text}${cite(d.b!.ref)}`
  if (d.kind === 'removed') return `**Removed** (${d.what}): ${d.a!.text}${cite(d.a!.ref)}`
  return d.values?.length ? `**Changed** (${d.what}): ${change(d)}${cite(`${d.a!.ref} → ${d.b!.ref}`)}` : `**Reworded** (${d.what}): “${shorten(d.a!.text, 110)}” → “${shorten(d.b!.text, 110)}”${cite(`${d.a!.ref} → ${d.b!.ref}`)}`
}
export function comparison(a: Doc, b: Doc): Answer & { diffs: Diff[] } {
  const diffs = compare(a, b); const count = (k: Diff['kind']) => diffs.filter((d) => d.kind === k).length
  const sources = diffs.slice(0, 15).flatMap((d) => [d.a, d.b].filter((s): s is Side => !!s).map((s): Source => ({ fileId: s.fileId, name: s.name, ref: s.ref, quote: shorten(s.text, 220) })))
  if (!diffs.length) return { found: true, diffs, sources, markdown: `**${a.name}** and **${b.name}** say the same things. I found no differences in their text.` }
  const shown = diffs.slice(0, 15)
  return { found: true, diffs, sources, points: diffs.map((d) => { const s = d.b ?? d.a!; return { fileId: s.fileId, text: s.text, ref: s.ref, kind: 'point' as const } }), markdown: [`Comparing **${a.name}** (earlier) with **${b.name}** (newer): ${listed([[count('changed'), 'changed'], [count('added'), 'added'], [count('removed'), 'removed']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`))}.`, '', ...shown.map((d) => `${d.n}. ${diffLine(d)}`), ...(diffs.length > shown.length ? ['', `…and ${diffs.length - shown.length} more. Ask for “difference ${shown.length + 1}” to see the next one.`] : [])].join('\n') }
}
export function explainDiff(d: Diff): string {
  if (d.kind !== 'changed') { const s = (d.b ?? d.a)!; return `Difference ${d.n} is something only **${s.name}** says (${d.what}):\n\n> ${s.text}${cite(s.ref)}\n\nThe other document has no matching statement, so it was ${d.kind === 'added' ? 'added in the newer one' : 'left out of the newer one'}.` }
  const lines = [`Difference ${d.n} is about **${d.what}**.`, '', `- **${d.a!.name}** says: ${d.a!.text}${cite(d.a!.ref)}`, `- **${d.b!.name}** says: ${d.b!.text}${cite(d.b!.ref)}`, '']
  const da = datesIn(d.a!.text), db = datesIn(d.b!.text); const x = da.find((p) => !db.some((q) => q.iso === p.iso)), y = db.find((q) => !da.some((p) => p.iso === q.iso))
  const ma = amountsIn(d.a!.text), mb = amountsIn(d.b!.text); const p = ma.find((m) => !mb.some((k) => k.value === m.value)), q = mb.find((m) => !ma.some((k) => k.value === m.value))
  const means: string[] = []
  if (x && y) { const n = daysBetween(x.iso, y.iso); means.push(`the date moved from ${longDate(x.iso)} to ${longDate(y.iso)}, ${Math.abs(n)} day${Math.abs(n) === 1 ? '' : 's'} ${n > 0 ? 'later' : 'earlier'}`) }
  if (p && q && p.cur === q.cur) { const n = q.value - p.value; means.push(`the amount went ${n > 0 ? 'up' : 'down'} by ${money(Math.abs(n), q.cur)}${p.value ? ` (${Math.abs((n / p.value) * 100).toFixed(1).replace(/\.0$/, '')}%)` : ''}`) }
  const names = d.values?.find((v) => v.from === responsibleIn(d.a!.text) && v.to === responsibleIn(d.b!.text)); if (names) means.push(`responsibility passed from ${names.from} to ${names.to}`)
  lines.push(means.length ? `So ${listed(means)}.` : d.values?.length ? `So ${listed(d.values.map((v) => `“${v.from}” became “${v.to}”`))}.` : 'The facts look the same; only the wording changed.')
  return lines.join('\n')
}

/** "Which document has the later deadline?" */
export function whichDeadline(docs: Doc[], want: 'later' | 'earlier'): Answer {
  const each = docs.map((d) => ({ d, dl: deadlines(d.content)[0] })); const have = each.filter((x) => x.dl).sort((a, b) => (a.dl.date < b.dl.date ? 1 : -1)); if (want === 'earlier') have.reverse()
  const none = each.filter((x) => !x.dl).map((x) => `**${x.d.name}**`)
  if (have.length < 2) return { found: false, sources: have.map((x) => src(x.d, x.dl.s)), markdown: `I can’t compare them: ${none.length ? `${listed(none)} ${none.length === 1 ? 'has' : 'have'} no deadline I can find` : 'I need two documents that each name a deadline'}.${have[0] ? ` **${have[0].d.name}** gives ${longDate(have[0].dl.date)}${cite(have[0].dl.s.ref)}.` : ''}` }
  const [x, y] = have; const n = Math.abs(daysBetween(x.dl.date, y.dl.date))
  return { found: true, sources: have.map((h) => src(h.d, h.dl.s)), focus: point(x.d, x.dl.s, 'deadline', x.dl.date), markdown: `${n ? `**${x.d.name}** has the ${want} deadline, by ${n} day${n === 1 ? '' : 's'}.` : 'Their main deadlines fall on the same day.'}\n\n${have.map((h) => `- **${h.d.name}**: ${longDate(h.dl.date)}${cite(h.dl.s.ref)}`).join('\n')}${none.length ? `\n\n${listed(none)} ${none.length === 1 ? 'has' : 'have'} no deadline I can find.` : ''}` }
}
