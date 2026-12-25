/** Turns a document's source into a real file, and checks the result before anyone is told it exists. */
import { parseMarkdown, plainText } from '@/lib/markdown'
import { MIME, identify } from '../extract'
import type { Cell, FileKind, Format, Sheet, Spec } from '../types'

export const FORMAT_NAME: Record<Format, string> = { txt: 'Text file', md: 'Markdown document', pdf: 'PDF', docx: 'Word document', xlsx: 'Excel spreadsheet', csv: 'CSV file', pptx: 'PowerPoint presentation' }
export const TABLES: Format[] = ['xlsx', 'csv']
/** Formats a document can be saved in: tables go to spreadsheets, writing goes to pages, and tables can be written out too. */
export const formatsFor = (s: Spec): Format[] => (s.sheets && !s.markdown ? ['xlsx', 'csv', 'pdf', 'docx', 'md', 'txt'] : ['pdf', 'docx', 'pptx', 'md', 'txt', ...(parseMarkdown(s.markdown ?? '').some((b) => b.t === 'table') ? (['xlsx', 'csv'] as Format[]) : [])])

const quote = (c: Cell) => { let s = c === null ? '' : String(c); if (typeof c === 'string' && /^[=+@\t]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }       // text that a spreadsheet would run as a formula is kept as text
export const toCsv = (s: Sheet) => `\ufeff${s.rows.map((r) => r.map(quote).join(',')).join('\r\n')}\r\n`
export function toText(markdown: string): string {
  return parseMarkdown(markdown).map((b) => {
    switch (b.t) {
      case 'heading': { const t = plainText(b.text); return `${b.level === 1 ? t.toUpperCase() : t}\n${(b.level === 1 ? '=' : '-').repeat(Math.min(72, t.length))}` }
      case 'para': return plainText(b.text)
      case 'quote': return plainText(b.text).split('\n').map((l) => `  ${l}`).join('\n')
      case 'list': { let n = b.start - 1; return b.items.map((i) => `${'  '.repeat(i.depth)}${b.ordered && !i.depth ? `${++n}.` : '-'} ${plainText(i.text)}`).join('\n') }
      case 'code': case 'math': return b.text
      case 'table': { const all = [b.head, ...b.rows].map((r) => r.map(plainText)); const w = b.head.map((_, i) => Math.max(...all.map((r) => r[i].length))); const row = (r: string[]) => r.map((c, i) => (b.right[i] ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  ').trimEnd(); return [row(all[0]), w.map((n) => '-'.repeat(n)).join('  '), ...all.slice(1).map(row)].join('\n') }
      default: return '----------'
    }
  }).join('\n\n') + '\n'
}
const num = (t: string): Cell => { const p = plainText(t).trim(); return /^[-−]?[₹$€£]?\s?[-−]?\d[\d,]*(?:\.\d+)?$/.test(p) ? +p.replace(/[₹$€£,\s]/g, '').replace('−', '-') : p || null }
/** Either form of a document from the other, so any of them can be exported. */
export function asSheets(s: Spec): Sheet[] {
  if (s.sheets) return s.sheets
  let last = s.title; const out: Sheet[] = []
  for (const b of parseMarkdown(s.markdown ?? '')) { if (b.t === 'heading') last = plainText(b.text); else if (b.t === 'table') out.push({ name: last, rows: [b.head.map(plainText), ...b.rows.map((r) => r.map(num))] }) }
  return out
}
export function asMarkdown(s: Spec): string {
  if (s.markdown) return s.markdown
  const cell = (c: Cell) => (c === null ? '' : typeof c === 'number' ? c.toLocaleString('en-US', { maximumFractionDigits: 2, useGrouping: !(Number.isInteger(c) && c > 1899 && c < 2200) }) : String(c).replace(/\|/g, '\\|'))
  return `# ${s.title}\n\n${s.sample ? '*Sample data, made up as an example.*\n\n' : ''}${(s.sheets ?? []).map((t) => { const cols = Math.max(...t.rows.map((r) => r.length)); const [h, ...rest] = t.rows; const isNum = Array.from({ length: cols }, (_, i) => rest.some((r) => typeof r[i] === 'number')); return `## ${t.name}\n\n| ${Array.from({ length: cols }, (_, i) => cell(h?.[i] ?? null)).join(' | ')} |\n| ${isNum.map((n) => (n ? '---:' : '---')).join(' | ')} |\n${rest.map((r) => `| ${Array.from({ length: cols }, (_, i) => cell(r[i] ?? null)).join(' | ')} |`).join('\n')}` }).join('\n\n')}\n`
}

export const fileName = (title: string, format: Format) => `${title.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'Document'}.${format}`

export async function render(spec: Spec, format: Format, onProgress?: (part: number) => void): Promise<Blob> {
  const md = { ...spec, markdown: asMarkdown(spec) }; let data: Uint8Array | string
  switch (format) {
    case 'pdf': data = await (await import('./pdf')).makePdf(md, onProgress); break
    case 'docx': data = (await import('./office')).makeDocx(md); break
    case 'pptx': data = (await import('./office')).makePptx(md); break
    case 'xlsx': data = (await import('./office')).makeXlsx({ ...spec, sheets: asSheets(spec) }); break
    case 'csv': data = toCsv(asSheets(spec)[0] ?? { name: '', rows: [] }); break
    case 'md': data = md.markdown; break
    default: data = toText(md.markdown)
  }
  const blob = new Blob([data as BlobPart], { type: MIME[format as FileKind] })
  // the finished bytes are opened the same way an uploaded file is: a writer that produced something unreadable is an error, not a success
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const seen = identify(`x.${format}`, bytes).kind; if (seen !== format) throw new Error('the finished file did not open as the format it should be')
  if (format !== 'pdf') { const { read } = await import('../extract/read'); if (!read(format, bytes, spec.title).chars) throw new Error('the finished file came out empty') }
  onProgress?.(1); return blob
}
