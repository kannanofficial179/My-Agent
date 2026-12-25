/** Builds and revises documents from what a conversation really found. Pure: text in, text out; nothing is made up to fill a section. */
import { joinSections, mdTable, plainText, sectionsOf } from '@/lib/markdown'
import type { Diff } from '../analyse'
import { cap, listed, shorten } from '../facts'
import type { Finding, Spec } from '../types'

export interface Known { findings: Finding[]; files: { id: string; name: string }[]; diffs?: { a: string; b: string; list: Diff[] } }
const nice = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
/** One finding of each kind for the same files: the newest wins. Answers are kept one per question. */
export const latest = (f: Finding[]) => [...new Map(f.filter((x) => x.kind !== 'recap').map((x) => [`${x.kind}|${[...x.files].sort().join()}|${x.kind === 'answer' ? x.title.toLowerCase() : ''}`, x])).values()]
/** Headings inside a finding go one level below the section they are put in. */
const timeless = (md: string) => md.replace(/ \((?:today|tomorrow|yesterday|(?:\d+|one) days? (?:from today|ago))\)/g, '').replace(/, which (?:is|was) (?:today|tomorrow|yesterday|\d+ days? (?:from today|ago))/g, '')      // a document is read on other days too
const inner = (md: string) => timeless(md).replace(/^(#{1,4}) /gm, (_, h: string) => `${h.length < 4 ? '###' : '####'} `).trim()
const TITLE: Record<Finding['kind'], string> = { summary: 'Summary of', answer: 'Questions answered', comparison: 'Differences', sheet: 'Expense analysis', cross: 'Spreadsheet against the documents', recap: '' }

export function conclusion(k: Known, full: boolean): string {
  const f = latest(k.findings).map((x) => ({ ...x, markdown: timeless(x.markdown) })); const lines: string[] = []; const pick = (md: string, re: RegExp) => re.exec(md)?.[1]?.replace(/\s*\*\([^)]*\)\*/g, '').trim()
  for (const x of f.filter((y) => y.kind === 'answer' && /deadline/i.test(y.title) && !/ means$/.test(y.title))) { const s = pick(x.markdown, /^(.+)$/m); if (s && !lines.includes(s)) lines.push(s) }
  if (k.diffs?.list.length) { const n = (t: Diff['kind']) => k.diffs!.list.filter((d) => d.kind === t).length; const top = k.diffs.list.filter((d) => d.values?.length).slice(0, full ? 3 : 1); lines.push(`${k.diffs.b} differs from ${k.diffs.a} in ${k.diffs.list.length} place${k.diffs.list.length === 1 ? '' : 's'} (${n('changed')} changed, ${n('added')} added, ${n('removed')} removed)${top.length ? `. ${full ? 'The changed facts include' : 'For example,'} ${listed(top.map((d) => `${d.what} (${d.values!.map((v) => `${v.from} to ${v.to}`).join(', ')})`))}` : ''}.`) }
  for (const x of f.filter((y) => y.kind === 'sheet')) { const t = pick(x.markdown, /^(\*\*Total[^\n]+)/m), h = pick(x.markdown, /^(Highest [^\n]+)/m); if (t) lines.push(t); if (h) lines.push(h) }
  const gaps = f.filter((y) => y.kind === 'cross').flatMap((x) => [...x.markdown.matchAll(/^\d+\. (.+(?:higher|lower)[^\n]*)$/gm)].map((m) => m[1])); if (gaps.length) lines.push(full ? `The spreadsheet and the documents don’t agree on: ${listed([...new Set(gaps.map((g) => plainText(g.split(':')[0]).toLowerCase()))].slice(0, 4))}.` : 'Some figures in the spreadsheet and the documents don’t agree.')
  if (!lines.length) { const s = f.find((x) => x.kind === 'summary'); const p = s && pick(s.markdown, /^1\. (.+)$/m); if (p) lines.push(p) }
  if (!lines.length) return ''
  if (!full) return lines.slice(0, 5).join('\n\n')
  const check = [...(gaps.length ? ['Confirm which figure is right wherever the spreadsheet and a document disagree.'] : []), ...(k.diffs?.list.some((d) => d.values?.length) ? [`Use the values in ${k.diffs.b} only once its changes are confirmed as the current version.`] : [])]
  return `Taken together, the files show the following.\n\n${lines.map((l) => `- ${l}`).join('\n')}${check.length ? `\n\n**Points to confirm**\n\n${check.map((c) => `- ${c}`).join('\n')}` : ''}`
}
export function comparisonSection(k: Known): string {
  if (!k.diffs?.list.length) return ''
  const cell = (s?: { text: string; ref: string }) => (s ? `${shorten(s.text, 170)} (${s.ref})` : '–'); const shown = k.diffs.list.slice(0, 25)
  return `This table sets **${k.diffs.a}** beside **${k.diffs.b}**.\n\n${mdTable(['#', 'Subject', k.diffs.a, k.diffs.b, 'Change'], shown.map((d) => [String(d.n), d.what, cell(d.a), cell(d.b), d.values?.length ? d.values.map((v) => `${v.from} → ${v.to}`).join('; ') : cap(d.kind === 'changed' ? 'reworded' : d.kind)]))}${k.diffs.list.length > shown.length ? `\n\n${k.diffs.list.length - shown.length} smaller differences are not listed.` : ''}`
}

export function buildReport(title: string, k: Known, now = new Date()): Spec {
  const f = latest(k.findings); const used = k.files.filter((x) => f.some((y) => y.files.includes(x.id))); const sections: { title: string; body: string }[] = []
  sections.push({ title: 'Overview', body: `This report brings together what was found in ${listed(used.map((x) => `**${x.name}**`))}. Every figure and date below comes from ${used.length === 1 ? 'that file' : 'those files'}; the place it was read from is given in brackets.` })
  for (const x of f.filter((y) => y.kind === 'summary')) sections.push({ title: `${TITLE.summary} ${nice(k.files.find((y) => y.id === x.files[0])?.name ?? 'the document')}`, body: inner(x.markdown.replace(/^\*\*[^\n]*The important points:\n+/, '')) })
  // an explanation of something that has its own section would only repeat it
  const has = (kind: Finding['kind']) => f.some((y) => y.kind === kind); const qa = f.filter((y) => y.kind === 'answer' && !/ means$/.test(y.title) && !(has('comparison') && /^Difference \d/.test(y.title))); if (qa.length) sections.push({ title: TITLE.answer, body: qa.map((x) => `### ${x.title}\n\n${inner(x.markdown)}`).join('\n\n') })
  for (const kind of ['comparison', 'sheet', 'cross'] as const) { const list = f.filter((y) => y.kind === kind); list.forEach((x, i) => sections.push({ title: list.length > 1 ? `${TITLE[kind]} (${i + 1})` : kind === 'comparison' && k.diffs ? `Differences between ${nice(k.diffs.a)} and ${nice(k.diffs.b)}` : kind === 'sheet' && !/expens/i.test(x.markdown) ? 'Spreadsheet analysis' : TITLE[kind], body: inner(x.markdown) })) }
  const end = conclusion(k, false); if (end) sections.push({ title: 'Conclusion', body: end })
  sections.push({ title: 'Sources', body: used.map((x) => `- ${x.name}`).join('\n') })
  return { title, markdown: joinSections({ title, lead: `*Prepared on ${now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} with Hobbay.*`, sections }) }
}
export const reportTitle = (k: Known) => { const n = k.files.filter((x) => k.findings.some((f) => f.files.includes(x.id))).map((x) => nice(x.name)); return n.length ? shorten(`Findings: ${listed(n)}`, 90) : 'Report' }

/** No content was given and none is known: headings with clearly marked gaps, never invented facts. */
export const outline = (title: string): Spec => ({ title, markdown: joinSections({ title, lead: '', sections: ['Introduction', 'Background', 'Details', 'Conclusion'].map((t) => ({ title: t, body: `[${{ Introduction: 'Say what this is about and who it is for', Background: 'Add what the reader needs to know first', Details: 'Add the main points, dates and figures', Conclusion: 'Add the outcome or what happens next' }[t]}]` })) }) })
export const hasGaps = (md: string) => /^\[[A-Z][^\]\n]{8,}\]$/m.test(md)

export const sampleExpenses = (now = new Date()): Spec => {
  const y = now.getFullYear(); const m = String(now.getMonth() + 1).padStart(2, '0'); const d = (n: number) => `${y}-${m}-${String(n).padStart(2, '0')}`
  const rows = [[d(2), 'Rent', 'Office rent', 25000], [d(4), 'Travel', 'Client visit, train', 3200], [d(7), 'Supplies', 'Printer paper and ink', 1850], [d(11), 'Food', 'Team lunch', 2400], [d(15), 'Travel', 'Taxi to airport', 950], [d(18), 'Software', 'Design tool subscription', 4500], [d(22), 'Utilities', 'Electricity', 3100], [d(26), 'Supplies', 'Notebooks', 600]]
  const total = rows.reduce((n, r) => n + (r[3] as number), 0)
  return { title: 'Sample expenses', sample: true, sheets: [{ name: 'Expenses', rows: [['Date', 'Category', 'Description', 'Amount'], ...rows, ['Total', null, null, total]], formulas: { [`D${rows.length + 2}`]: `SUM(D2:D${rows.length + 1})` } }] }
}

// ---------------------------------------------------------------- revising
export type Revised = { spec: Spec; did: string[] } | { ask: string; want: 'title' | 'text'; about?: string }
const ORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, last: -1, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5 }
const quoted = (s: string) => /[“"']([^”"']{2,200})[”"']/.exec(s)?.[1]

/**
 * Applies a request to a document. Several changes in one sentence ("add X and improve Y") are done in order.
 * Null means nothing in the request was understood as a change; `ask` means one detail is missing.
 */
export function revise(spec: Spec, request: string, k: Known): Revised | null {
  if (!spec.markdown) return reviseTable(spec, request)
  const doc = sectionsOf(spec.markdown); const did: string[] = []; const at = (re: RegExp) => doc.sections.findIndex((s) => re.test(s.title))
  const text = /(?::|\bsaying\b|\bthat says\b|\bwith the text\b)\s*([\s\S]{3,})$/i.exec(request)?.[1]?.trim(); const head = (text ? request.slice(0, request.length - text.length) : request).trim()
  const beforeEnd = () => { const i = at(/^(conclusion|sources|references|appendix)/i); return i < 0 ? doc.sections.length : i }
  const put = (title: string, body: string, where: number, word = 'Added') => { const i = doc.sections.findIndex((s) => s.title.toLowerCase() === title.toLowerCase()); if (i >= 0) { doc.sections[i].body = body; did.push(`updated “${title}”`) } else { doc.sections.splice(where, 0, { title, body }); did.push(`${word.toLowerCase()} “${title}”`) } }
  const which = (s: string): number => {
    const o = /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|last|\dth|1st|2nd|3rd)\b (?:section|part|heading|paragraph)/i.exec(s)?.[1].toLowerCase() ?? (/\bsection (\d)\b/i.exec(s)?.[1] ? `#${/\bsection (\d)\b/i.exec(s)![1]}` : '')
    if (o) { const n = o.startsWith('#') ? +o.slice(1) : ORD[o]; const i = n < 0 ? doc.sections.length - 1 : n - 1; return i < doc.sections.length ? i : -2 }
    const low = s.toLowerCase(); return doc.sections.findIndex((x) => low.includes(x.title.toLowerCase()) || (/^\w+$/.test(x.title) && new RegExp(`\\b${x.title.slice(0, 6)}`, 'i').test(s)))
  }
  const swap = /\b(?:replace|change|correct)\s+[“"']?(.+?)[”"']?\s+(?:with|to|by)\s+[“"']?(.+?)[”"']?\s*$/i.exec(request)
  for (const part of head.split(/\s*(?:,\s*and|,|;|\band then\b|\bthen\b|\band\b(?=\s+(?:please\s+)?(?:add|include|insert|improve|change|remove|delete|make|correct|fix|rewrite|update|shorten|expand|write|rename|set|generate|finali[sz]e)\b))\s*/i).filter((p) => p.trim())) {
    if (/\btitle\b|\brename\b/i.test(part) && /\b(change|rename|set|update|correct|new|make)\b/i.test(part)) {
      const t = text ?? quoted(part) ?? /\b(?:to|as|be)\s+(.{2,120})$/i.exec(part)?.[1]; if (!t) return { ask: 'What should the new title be?', want: 'title' }
      doc.title = cap(t.replace(/^[“"']|[”"'.]$/g, '').trim()); did.push(`changed the title to “${doc.title}”`); continue
    }
    if (/\b(remove|delete|drop|take out)\b/i.test(part)) { const i = which(part); if (i >= 0) { did.push(`removed “${doc.sections[i].title}”`); doc.sections.splice(i, 1) } continue }
    if (/\b(add|include|insert|write|append|give it|improve|rewrite|expand|strengthen|update|better)\b/i.test(part)) {
      const improve = /\b(improve|rewrite|expand|strengthen|better)\b/i.test(part)
      if (/\bconclusion\b/i.test(part)) { const body = text ?? conclusion(k, improve || at(/^conclusion/i) >= 0); if (!body) return { ask: 'What should the conclusion say?', want: 'text', about: 'Conclusion' }; const i = at(/^conclusion/i); if (i >= 0) { doc.sections[i].body = body; did.push('rewrote the conclusion') } else put('Conclusion', body, at(/^(sources|references|appendix)/i) < 0 ? doc.sections.length : at(/^(sources|references|appendix)/i)); continue }
      if (/\b(introduction|intro)\b/i.test(part)) { const topics = doc.sections.filter((s) => !/^(introduction|overview|sources|conclusion)/i.test(s.title)).map((s) => s.title.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())); const body = text ?? (hasGaps(spec.markdown) || !topics.length ? '' : `This document${k.files.length ? ` is based on ${listed(k.files.map((f) => f.name))} and` : ''} covers ${listed(topics)}.`); if (!body) return { ask: 'What should the introduction say?', want: 'text', about: 'Introduction' }; put('Introduction', body, 0); continue }
      if (/\bcompar/i.test(part) && !improve) { const body = text ?? comparisonSection(k); if (!body) return { ask: 'I have no comparison to put there yet. Which two files should I compare first, or what should the section say?', want: 'text', about: 'Comparison' }; put('Comparison', body, beforeEnd()); continue }
      if (/\bsummary table|\btable\b/i.test(part)) { const body = text ?? summaryTable(k, doc.sections); if (!body) return { ask: 'What should the table hold? Give me the columns and rows.', want: 'text', about: 'Summary table' }; put('Summary table', body, at(/^(introduction|overview)/i) + 1); continue }
      if (/\b(executive )?summary\b/i.test(part)) { const body = text ?? conclusion(k, false); if (!body) return { ask: 'What should the summary say?', want: 'text', about: 'Summary' }; put('Summary', body, 0); continue }
      const named = quoted(part) ?? /\b(?:section|part|paragraph|heading)\s+(?:about|on|called|named|for|titled)\s+(.{2,60})$/i.exec(part)?.[1] ?? /\ba(?:n)?\s+(?:new |separate |short )?(.{2,50}?)\s+section\b/i.exec(part)?.[1]
      if (named && !improve) { const title = cap(named.trim()); if (!text) return { ask: `What should “${title}” say?`, want: 'text', about: title }; put(title, text, beforeEnd()); continue }
    }
    if (/\bfinal(?:i[sz]e)?\b/i.test(part)) { did.push('marked it as the final version'); continue }
    if (/\b(shorter|shorten|concise|brief|trim)\b/i.test(part)) {
      const target = which(part); let cut = 0
      doc.sections.forEach((s, i) => { if (target >= 0 && i !== target) return; const paras = s.body.split(/\n{2,}/).map((p) => { if (/^\s*[|#>]/.test(p)) return p; if (/^\s*(?:[-*]|\d+\.) /.test(p)) return p.split('\n').slice(0, 4).join('\n'); return p.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ') }); const next = paras.join('\n\n'); if (next.length < s.body.length) cut++; s.body = next })
      if (cut) did.push(`shortened ${cut} section${cut === 1 ? '' : 's'}`); continue
    }
    const i = which(part)
    if (i === -2) return { ask: `This document has ${doc.sections.length} sections: ${listed(doc.sections.map((s) => `“${s.title}”`))}. Which one?`, want: 'text' }
    if (i >= 0 && /\b(correct|fix|change|edit|rewrite|update|replace|improve|expand)\b/i.test(part)) { if (!text) return { ask: `What should “${doc.sections[i].title}” say instead?`, want: 'text', about: doc.sections[i].title }; doc.sections[i].body = text; did.push(`rewrote “${doc.sections[i].title}”`) }
  }
  if (!did.length && swap) { const from = swap[1].trim(); const md = joinSections(doc); const n = md.split(from).length - 1; if (n) { return { spec: { ...spec, title: doc.title.split(from).join(swap[2]), markdown: md.split(from).join(swap[2]) }, did: [`replaced “${from}” with “${swap[2]}” in ${n} place${n === 1 ? '' : 's'}`] } } }
  return did.length ? { spec: { ...spec, title: doc.title || spec.title, markdown: joinSections(doc) }, did } : null
}
/** Puts text into one named section (the answer to "What should the introduction say?"). */
export function setSection(spec: Spec, title: string, body: string): Spec {
  const doc = sectionsOf(spec.markdown ?? ''); const i = doc.sections.findIndex((s) => s.title.toLowerCase() === title.toLowerCase()); const end = doc.sections.findIndex((s) => /^(conclusion|sources|references)/i.test(s.title))
  if (i >= 0) doc.sections[i].body = body; else doc.sections.splice(/^(introduction|summary)$/i.test(title) ? 0 : /^conclusion$/i.test(title) || end < 0 ? doc.sections.length : end, 0, { title, body })
  return { ...spec, markdown: joinSections(doc) }
}
function summaryTable(k: Known, sections: { title: string; body: string }[]): string {
  const f = latest(k.findings); const plain = (s = '') => plainText(s).replace(/\s*\([^)]*(?:page|row|line|section)[^)]*\)/gi, '').trim(); const rows: string[][] = []
  for (const x of f) { const first = plain(x.markdown.split('\n').find((l) => l.trim() && !/^(\*\*[^*]+\*\* is titled|Comparing )/.test(l)) ?? ''); const names = listed(k.files.filter((y) => x.files.includes(y.id)).map((y) => y.name)); rows.push([x.title, shorten(x.kind === 'summary' ? plain(/^1\. (.+)$/m.exec(x.markdown)?.[1]) : x.kind === 'comparison' ? plain(/: (.+)$/m.exec(x.markdown.split('\n')[0])?.[1]) : first, 160), names]) }
  if (rows.length) return mdTable(['Topic', 'Finding', 'From'], rows)
  const own = sections.filter((s) => s.body && !/^\[/.test(s.body)).map((s) => [s.title, shorten(plain(s.body.split('\n')[0]), 160)]); return own.length ? mdTable(['Section', 'Main point'], own) : ''
}
function reviseTable(spec: Spec, request: string): Revised | null {
  if (/\btitle\b|\brename\b/i.test(request)) { const t = quoted(request) ?? /\b(?:to|as)\s+(.{2,80})$/i.exec(request)?.[1]; return t ? { spec: { ...spec, title: cap(t.trim()) }, did: [`changed the title to “${cap(t.trim())}”`] } : { ask: 'What should the new title be?', want: 'title' } }
  if (/\bfinal/i.test(request)) return { spec, did: ['marked it as the final version'] }
  const row = /\badd (?:a |another )?(?:row|entry|line)[:\s]+(.+)$/i.exec(request)?.[1]; const s = spec.sheets?.[0]; if (!row || !s) return null
  const cells = row.split(/\s*[,|]\s*/).map((c): string | number => (/^\d[\d,]*(\.\d+)?$/.test(c) ? +c.replace(/,/g, '') : c)); const rows = s.rows.map((r) => [...r]); const end = rows.findIndex((r, i) => i > 0 && /^total/i.test(String(r[0] ?? ''))); const formulas: Record<string, string> = {}
  rows.splice(end < 0 ? rows.length : end, 0, cells)
  if (end >= 0) { const total = rows[end + 1]; total.forEach((c, i) => { if (typeof c === 'number') { total[i] = rows.slice(1, end + 1).reduce((n, r) => n + (typeof r[i] === 'number' ? (r[i] as number) : 0), 0); const L = String.fromCharCode(65 + i); formulas[`${L}${end + 2}`] = `SUM(${L}2:${L}${end + 1})` } }) }
  return { spec: { ...spec, sheets: [{ ...s, rows, formulas }, ...(spec.sheets ?? []).slice(1)] }, did: [`added a row (${cells.join(', ')})`] }
}
