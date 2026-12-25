/** Word, Excel and PowerPoint files are zip archives of XML. Only the parts that hold text are unpacked. */
import { strFromU8, unzipSync } from 'fflate'
import type { Block, Cell, Content, Sheet } from '../types'
import { evaluateMissing } from './formula'
import { attrsOf, decode, kid, kids, parseXml, walk, type XNode } from './xml'

const MAX_UNPACKED = 300 * 1024 * 1024          // a small file that unpacks to more than this is refused rather than read
export class FileProblem extends Error {}

export function unpack(bytes: Uint8Array, wanted: RegExp): Record<string, string> {
  let total = 0
  const parts = unzipSync(bytes, { filter: (f) => { if (!wanted.test(f.name)) return false; total += f.originalSize; if (total > MAX_UNPACKED) throw new FileProblem('This file unpacks to an unusually large size, so it wasn’t opened.'); return true } })
  return Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strFromU8(v)]))
}
/** Which Office format is inside a zip, from what it holds rather than its name. */
export function officeKind(bytes: Uint8Array): 'docx' | 'xlsx' | 'pptx' | null {
  let kind: 'docx' | 'xlsx' | 'pptx' | null = null
  unzipSync(bytes, { filter: (f) => { if (f.name === 'word/document.xml') kind = 'docx'; else if (f.name === 'xl/workbook.xml') kind = 'xlsx'; else if (f.name === 'ppt/presentation.xml') kind = 'pptx'; return false } })
  return kind
}

const done = (blocks: Block[], extra: Partial<Content> = {}): Content => ({ blocks, warnings: [], chars: blocks.reduce((n, b) => n + b.text.length, 0), ...extra })
const relsOf = (xml: string | undefined) => new Map(xml ? kids(kid(parseXml(xml), 'Relationships'), 'Relationship').map((r) => [r.attrs.Id, r.attrs.Target]) : [])

// ---------------------------------------------------------------- Word
function textOf(p: XNode): string {
  let out = ''
  for (const n of kids(p)) {
    if (n.name === 't') out += n.kids.filter((k) => typeof k === 'string').join('')
    else if (n.name === 'tab') out += '\t'
    else if (n.name === 'br' || n.name === 'cr') out += '\n'
    else if (!/^(del|pPr|rPr|instrText|footnoteReference)$/.test(n.name)) out += textOf(n)
  }
  return out
}
export function readDocx(bytes: Uint8Array): Content {
  const parts = unpack(bytes, /^word\/(document|styles)\.xml$/)
  if (!parts['word/document.xml']) throw new FileProblem('This doesn’t look like a Word document.')
  const headingStyles = new Set<string>()
  if (parts['word/styles.xml']) for (const s of kids(kid(parseXml(parts['word/styles.xml']), 'styles'), 'style')) if (/^(heading \d|title)$/i.test(kid(s, 'name')?.attrs.val ?? '') || kid(s, 'pPr', 'outlineLvl')) headingStyles.add(s.attrs.styleId)
  const blocks: Block[] = []; let section: string | undefined; let para = 0; let table = 0
  const visit = (parent: XNode | undefined) => {
    for (const n of kids(parent)) {
      if (n.name === 'p') {
        const text = textOf(n).replace(/[ \t]+/g, ' ').trim(); if (!text) continue
        para++
        const style = kid(n, 'pPr', 'pStyle')?.attrs.val ?? ''
        if ((headingStyles.has(style) || /^(heading\d|title)$/i.test(style)) && text.length < 200) { section = text; blocks.push({ kind: 'heading', ref: `heading “${text}”`, text, section }) }
        else blocks.push({ kind: 'para', ref: section ? `section “${section}”` : `paragraph ${para}`, text, section })
      } else if (n.name === 'tbl') {
        table++
        kids(n, 'tr').forEach((r, i) => {
          const cells = kids(r, 'tc').map((c) => [...walk(c)].filter((x) => x.name === 'p').map(textOf).join(' ').replace(/\s+/g, ' ').trim())
          if (cells.some(Boolean)) blocks.push({ kind: 'row', ref: `table ${table}, row ${i + 1}`, text: cells.join(' | '), section })
        })
      } else if (n.name === 'sdt') visit(kid(n, 'sdtContent'))
      else if (n.name === 'ins') visit(n)
    }
  }
  visit(kid(parseXml(parts['word/document.xml']), 'document', 'body'))
  return done(blocks)
}

// ---------------------------------------------------------------- PowerPoint
export function readPptx(bytes: Uint8Array): Content {
  const parts = unpack(bytes, /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/)
  const rels = relsOf(parts['ppt/_rels/presentation.xml.rels'])
  const order = kids(kid(parseXml(parts['ppt/presentation.xml'] ?? ''), 'presentation', 'sldIdLst'), 'sldId').map((s) => `ppt/${(rels.get(s.attrs['r:id']) ?? '').replace(/^\/?(ppt\/)?/, '')}`).filter((p) => parts[p])
  const blocks: Block[] = []
  order.forEach((path, i) => {
    const ref = `slide ${i + 1}`; let section: string | undefined
    for (const sp of walk(parseXml(parts[path]))) {
      if (sp.name === 'tr') { blocks.push({ kind: 'row', ref, section, text: kids(sp, 'tc').map((c) => [...walk(c)].filter((x) => x.name === 't').map((t) => t.kids.join('')).join('')).join(' | ') }); continue }
      if (sp.name !== 'sp') continue
      const title = /^(title|ctrTitle)$/.test(kid(sp, 'nvSpPr', 'nvPr', 'ph')?.attrs.type ?? '')
      for (const p of kids(kid(sp, 'txBody'), 'p')) {
        const text = [...walk(p)].filter((x) => x.name === 't').map((t) => t.kids.join('')).join('').trim(); if (!text) continue
        if (title) section = text
        blocks.push({ kind: title ? 'heading' : 'para', ref, text, section })
      }
    }
  })
  return done(blocks, { pages: order.length })
}

// ---------------------------------------------------------------- Excel
export const colName = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }
export const colIndex = (letters: string) => [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
const MAX_ROWS = 50_000

function dateStyles(xml: string | undefined): Set<number> {
  const out = new Set<number>(); if (!xml) return out
  const root = kid(parseXml(xml), 'styleSheet')
  const custom = new Map(kids(kid(root, 'numFmts'), 'numFmt').map((f) => [f.attrs.numFmtId, f.attrs.formatCode ?? '']))
  kids(kid(root, 'cellXfs'), 'xf').forEach((x, i) => { const id = +(x.attrs.numFmtId ?? 0); const code = (custom.get(String(id)) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); if ((id >= 14 && id <= 17) || id === 22 || /[dy]/i.test(code)) out.add(i) })
  return out
}
/** Excel counts days from 30 December 1899 (or 1904 in old Mac files). */
const serialDate = (n: number, d1904: boolean) => new Date(Math.round((n + (d1904 ? 1462 : 0) - 25569) * 86400_000)).toISOString().slice(0, 10)

export function readXlsx(bytes: Uint8Array): Content {
  const parts = unpack(bytes, /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/)
  if (!parts['xl/workbook.xml']) throw new FileProblem('This doesn’t look like an Excel workbook.')
  const book = kid(parseXml(parts['xl/workbook.xml']), 'workbook'); const rels = relsOf(parts['xl/_rels/workbook.xml.rels'])
  const d1904 = /^(1|true)$/.test(kid(book, 'workbookPr')?.attrs.date1904 ?? '')
  const strings = parts['xl/sharedStrings.xml'] ? kids(kid(parseXml(parts['xl/sharedStrings.xml']), 'sst'), 'si').map((si) => [...walk(si)].filter((x) => x.name === 't').map((t) => t.kids.join('')).join('')) : []
  const dates = dateStyles(parts['xl/styles.xml']); const warnings: string[] = []; const sheets: Sheet[] = []; const missing: { sheet: Sheet; cell: string }[] = []
  for (const s of kids(kid(book, 'sheets'), 'sheet')) {
    const xml = parts[`xl/${(rels.get(s.attrs['r:id']) ?? '').replace(/^\/?(xl\/)?/, '')}`]; if (!xml) continue
    if (!/<\/(?:\w+:)?worksheet>\s*$/.test(xml)) throw new FileProblem('This workbook is damaged.')
    const sheet: Sheet = { name: s.attrs.name ?? `Sheet ${sheets.length + 1}`, rows: [] }; const formulas: Record<string, string> = {}
    // rows are read one at a time: a tree of a large sheet would take many times its size in memory
    for (const r of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      const n = +(attrsOf(r[1]).r ?? sheet.rows.length + 1); if (n > MAX_ROWS) { warnings.push(`Only the first ${MAX_ROWS.toLocaleString('en-US')} rows of “${sheet.name}” were read.`); break }
      const cells: Cell[] = []; let next = 0
      for (const c of (r[2] ?? '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const a = attrsOf(c[1]); const at = a.r ? colIndex(/^[A-Z]+/i.exec(a.r)![0]) : next; next = at + 1; if (at > 1000) continue
        const body = c[2] ?? ''; const raw = /<(?:\w+:)?v[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1]; const f = /<(?:\w+:)?f\b[^>]*?>([\s\S]*?)<\/(?:\w+:)?f>/.exec(body)?.[1]
        const name = `${colName(at)}${n}`; if (f) formulas[name] = decode(f)
        let v: Cell = null
        if (a.t === 'inlineStr') v = [...body.matchAll(/<(?:\w+:)?t[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((t) => decode(t[1])).join('')
        else if (raw?.trim()) v = a.t === 's' ? (strings[+raw] ?? '') : a.t === 'str' || a.t === 'e' ? decode(raw) : a.t === 'b' ? raw === '1' : dates.has(+(a.s ?? -1)) && +raw > 0 ? serialDate(+raw, d1904) : +raw
        else if (f) missing.push({ sheet, cell: name })
        while (cells.length < at) cells.push(null)
        cells[at] = typeof v === 'string' ? v.trim() || null : v
      }
      while (sheet.rows.length < n - 1) sheet.rows.push([])
      sheet.rows[n - 1] = cells
    }
    if (Object.keys(formulas).length) sheet.formulas = formulas
    if (/hidden/i.test(s.attrs.state ?? '')) warnings.push(`The sheet “${sheet.name}” is hidden in the workbook.`)
    sheets.push(sheet)
  }
  // a workbook written by a program may hold formulas with no saved result: the simple ones are worked out here
  if (missing.length) { const left = evaluateMissing(sheets, missing); if (left.length) warnings.push(`${left.length} formula${left.length === 1 ? ' has' : 's have'} no saved result (${left.slice(0, 3).join(', ')}). Open and save the workbook in Excel to fill ${left.length === 1 ? 'it' : 'them'} in.`) }
  return sheetContent(sheets, warnings)
}

/** Row blocks pair each value with its column name, so a row still makes sense on its own. */
export function sheetContent(sheets: Sheet[], warnings: string[] = []): Content {
  const blocks: Block[] = []
  for (const s of sheets) {
    const head = headerRow(s.rows); const names = head >= 0 ? s.rows[head] : []
    s.rows.forEach((r, i) => { if (blocks.length < 5000 && i !== head && r.some((c) => c !== null)) blocks.push({ kind: 'row', ref: `${s.name}, row ${i + 1}`, section: s.name, text: r.map((c, k) => (c === null ? '' : i > head && names[k] ? `${names[k]}: ${c}` : String(c))).filter(Boolean).join(' | ') }) })
  }
  return done(blocks, { sheets, warnings })
}
/** The first row with two or more names in it and values underneath. -1 when there is none. */
export function headerRow(rows: Cell[][]): number {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const r = rows[i] ?? []; const filled = r.filter((c) => c !== null)
    if (filled.length >= 2 && filled.every((c) => typeof c === 'string' && !/^\d{4}-\d\d-\d\d$|^[-₹$€£\d.,\s]+$/.test(c)) && (rows[i + 1] ?? []).some((c) => c !== null)) return i
  }
  return -1
}
