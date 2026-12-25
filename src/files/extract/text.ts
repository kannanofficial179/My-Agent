/** Plain text, Markdown and CSV. */
import type { Block, Cell, Content } from '../types'
import { FileProblem, sheetContent } from './office'

export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  if (bytes.subarray(0, 8000).includes(0)) throw new FileProblem('This file holds binary data, not text.')
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\ufeff/, '') } catch { return new TextDecoder('windows-1252').decode(bytes) }
}

export function readText(text: string, markdown = false): Content {
  const blocks: Block[] = []; let section: string | undefined; let buf: string[] = []; let from = 1
  const flush = () => { const t = buf.join(' ').trim(); if (t) blocks.push({ kind: 'para', ref: section ? `section “${section}”` : `line ${from}`, text: t, section }); buf = [] }
  text.split(/\r\n?|\n/).forEach((line, i) => {
    const t = line.trim(); const head = markdown ? /^#{1,6}\s+(.+?)\s*#*$/.exec(t)?.[1] : undefined
    if (head) { flush(); section = head; blocks.push({ kind: 'heading', ref: `heading “${head}”`, text: head, section }); return }
    if (!t || /^([-*_])\1{2,}$/.test(t)) { flush(); return }
    if (markdown && /^\|?[\s:|-]+\|[\s:|-]*$/.test(t)) return                                        // the line under a table's header
    const own = /^(?:[-*•]\s+|\d+[.)]\s+|\|)/.test(t) || /^[^.:]{2,40}:\s/.test(t)                     // list items, table rows and "Key: value" lines stand alone
    if (own) flush()
    if (!buf.length) from = i + 1
    buf.push(markdown ? t.replace(/^\||\|$/g, '').replace(/\*\*|__|`/g, '').replace(/^[-*]\s+/, '') : t.replace(/^[-*•]\s+/, ''))
    if (own) flush()
  })
  flush()
  return { blocks, warnings: [], chars: text.length }
}

/** Splits CSV by the rules of RFC 4180. The separator is whichever of , ; tab | splits the first lines most evenly. */
export function parseCsv(text: string): Cell[][] {
  const first = text.split(/\r\n?|\n/).filter((l) => l.trim()).slice(0, 5)
  const sep = [',', ';', '\t', '|'].map((d) => { const n = first.map((l) => l.replace(/"[^"]*"/g, '').split(d).length - 1); return { d, n: Math.min(...(n.length ? n : [0])) } }).sort((a, b) => b.n - a.n)[0].d
  const rows: Cell[][] = []; let row: Cell[] = []; let cur = ''; let quoted = false; let was = false
  const cell = () => { const t = cur.trim(); row.push(!t ? null : !was && /^-?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{2,3})+)(?:\.\d+)?$/.test(t) ? +t.replace(/,/g, '') : t); cur = ''; was = false }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else quoted = false } else cur += c }
    else if (c === '"' && !cur.trim()) { quoted = true; was = true; cur = '' }
    else if (c === sep) cell()
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; cell(); rows.push(row); row = [] }
    else cur += c
  }
  if (quoted) throw new FileProblem('This CSV has an opening quote that is never closed, so its rows can’t be told apart.')
  if (cur || row.length) { cell(); rows.push(row) }
  return rows
}
export function readCsv(text: string, name: string): Content {
  let rows = parseCsv(text); const warnings: string[] = []
  if (rows.length > 50_000) { rows = rows.slice(0, 50_000); warnings.push('Only the first 50,000 rows were read.') }
  return sheetContent([{ name: name.replace(/\.[^.]+$/, ''), rows }], warnings)
}
