/** Writes real Word, Excel and PowerPoint files: the XML parts each format needs, zipped. */
import { strToU8, zipSync } from 'fflate'
import { parseInline, parseMarkdown, plainText, type MdBlock } from '@/lib/markdown'
import { escapeXml as x } from '../extract/xml'
import { colName, headerRow } from '../extract/office'
import type { Cell, Sheet, Spec } from '../types'
import { paint } from './colour'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const zip = (parts: Record<string, string>, spec: Spec) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(HEAD + paint(v, spec))])), { level: 6 })
const types = (list: [string, string][]) => `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([p, t]) => `<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-${t}+xml"/>`).join('')}</Types>`
const rels = (list: [string, string, string?][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([type, target, mode], i) => `<Relationship Id="rId${i + 1}" Type="${type.startsWith('http') ? type : `${REL}/${type}`}" Target="${x(target)}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`
const core = (title: string) => `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(title)}</dc:title><dc:creator>Hobbay</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`
const CORE: [string, string] = ['docProps/core.xml', 'package.core-properties']
const CORE_REL: [string, string] = ['http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml']

// ---------------------------------------------------------------- Word
export function makeDocx(spec: Spec): Uint8Array {
  const links: string[] = []; let lists = 0; const starts: number[] = []
  const run = (text: string, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${x(text)}</w:t></w:r>`
  const runs = (md: string, base = '') => parseInline(md).map((i) => {
    if (i.t === 'br') return '<w:r><w:br/></w:r>'
    if (i.t === 'link') { links.push(i.href); return `<w:hyperlink r:id="rId${links.length + 3}">${run(i.v, `${base}<w:color w:val="755B2F"/><w:u w:val="single"/>`)}</w:hyperlink>` }
    return run(i.v, (i.t === 'code' ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : '') + base + (i.t === 'bold' ? '<w:b/>' : i.t === 'italic' ? '<w:i/>' : i.t === 'strike' ? '<w:strike/>' : ''))
  }).join('')
  const p = (inner: string, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`
  const block = (b: MdBlock): string => {
    switch (b.t) {
      case 'heading': return p(runs(b.text), `<w:pStyle w:val="${b.level === 1 ? 'Title' : `Heading${Math.min(3, b.level - 1)}`}"/>`)
      case 'para': return p(runs(b.text))
      case 'quote': return p(runs(b.text), '<w:pStyle w:val="Quote"/>')
      case 'math': return p(run(b.text, '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>'), '<w:jc w:val="center"/>')
      case 'code': return b.text.split('\n').map((l) => p(run(l), '<w:pStyle w:val="Code"/>')).join('')
      case 'hr': return p('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9BFA8"/></w:pBdr>')
      case 'list': { let num = 1; if (b.ordered) { starts.push(b.start); num = 1 + ++lists } return b.items.map((i) => p(runs(i.text), `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${i.depth}"/><w:numId w:val="${num}"/></w:numPr>`)).join('') }
      case 'table': {
        const w = Math.floor(9360 / b.head.length); const cell = (t: string, i: number, head: boolean) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="F1E9D8"/>' : ''}</w:tcPr>${p(runs(t, head ? '<w:b/>' : ''), `<w:spacing w:before="40" w:after="40"/>${b.right[i] ? '<w:jc w:val="right"/>' : ''}`)}</w:tc>`
        return `<w:tbl><w:tblPr><w:tblW w:w="${w * b.head.length}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="D8CFBB"/>`).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${b.head.map(() => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid><w:tr><w:trPr><w:tblHeader/></w:trPr>${b.head.map((c, i) => cell(c, i, true)).join('')}</w:tr>${b.rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, i) => cell(c, i, false)).join('')}</w:tr>`).join('')}</w:tbl>${p('')}`
      }
    }
  }
  const body = parseMarkdown(spec.markdown ?? '').map(block).join('')
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  const heading = (n: number, size: number, before: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="755B2F"/><w:sz w:val="${size}"/></w:rPr></w:style>`
  const styles = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="200"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/></w:rPr></w:style>${heading(1, 30, 320)}${heading(2, 25, 240)}${heading(3, 22, 200)}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="C9A96A"/></w:pBdr><w:ind w:left="300"/></w:pPr><w:rPr><w:color w:val="55585E"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F6F3EA"/><w:spacing w:after="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/></w:rPr></w:style></w:styles>`
  const levels = (ordered: boolean) => [0, 1, 2, 3].map((l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? (l % 2 ? 'lowerLetter' : 'decimal') : 'bullet'}"/><w:lvlText w:val="${ordered ? `%${l + 1}.` : l % 2 ? '–' : '•'}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${500 + l * 400}" w:hanging="320"/></w:pPr></w:lvl>`).join('')
  // each numbered list gets its own numbering, or the second one would carry on from the first
  const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${starts.map((s, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${s}"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`
  const footer = `<w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="777A80"/><w:sz w:val="17"/></w:rPr><w:t xml:space="preserve">Page </w:t></w:r><w:r><w:rPr><w:color w:val="777A80"/><w:sz w:val="17"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`
  return zip({
    '[Content_Types].xml': types([['word/document.xml', 'officedocument.wordprocessingml.document.main'], ['word/styles.xml', 'officedocument.wordprocessingml.styles'], ['word/numbering.xml', 'officedocument.wordprocessingml.numbering'], ['word/footer1.xml', 'officedocument.wordprocessingml.footer'], CORE]),
    '_rels/.rels': rels([['officeDocument', 'word/document.xml'], CORE_REL]), 'docProps/core.xml': core(spec.title),
    'word/_rels/document.xml.rels': rels([['styles', 'styles.xml'], ['numbering', 'numbering.xml'], ['footer', 'footer1.xml'], ...links.map((l): [string, string, string] => ['hyperlink', l, 'External'])]),
    'word/document.xml': `<w:document ${W}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1270" w:right="1270" w:bottom="1270" w:left="1270" w:header="700" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/styles.xml': styles, 'word/numbering.xml': numbering, 'word/footer1.xml': footer,
  }, spec)
}

// ---------------------------------------------------------------- Excel
const sheetName = (n: string, used: Set<string>) => { const base = (n.replace(/[\\/?*[\]:]/g, ' ').trim() || 'Sheet').slice(0, 28); let s = base; for (let i = 2; used.has(s.toLowerCase()); i++) s = `${base} ${i}`; used.add(s.toLowerCase()); return s }
const isTotal = (r: Cell[]) => /^(?:grand |sub[- ]?)?total/i.test(String(r.find((c) => c !== null) ?? ''))
export function makeXlsx(spec: Spec): Uint8Array {
  const used = new Set<string>(); const sheets = (spec.sheets ?? []).map((s) => ({ ...s, name: sheetName(s.name, used) }))
  const N = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const sheet = (s: Sheet) => {
    const head = headerRow(s.rows); const cols = Math.max(1, ...s.rows.map((r) => r.length))
    const width = Array.from({ length: cols }, (_, c) => Math.min(48, Math.max(9, ...s.rows.slice(0, 500).map((r) => String(r[c] ?? '').length + 3))))
    const cell = (v: Cell, r: number, c: number, strong: number) => {
      const at = `${colName(c)}${r + 1}`; const f = s.formulas?.[at]
      if (f) return `<c r="${at}" s="${strong ? 3 : 2}"${typeof v === 'string' ? ' t="str"' : ''}><f>${x(f.replace(/^=/, ''))}</f>${v === null ? '' : `<v>${x(String(v))}</v>`}</c>`
      if (v === null) return strong ? `<c r="${at}" s="${strong}"/>` : ''
      if (typeof v === 'number') return `<c r="${at}" s="${strong || (Number.isInteger(v) && v >= 1900 && v < 2200 ? 0 : 2)}"><v>${v}</v></c>`
      if (typeof v === 'boolean') return `<c r="${at}" t="b"><v>${+v}</v></c>`
      return `<c r="${at}" t="inlineStr"${strong ? ` s="${strong}"` : ''}><is><t xml:space="preserve">${x(v)}</t></is></c>`
    }
    const rows = s.rows.map((r, i) => { const strong = i === head ? 1 : isTotal(r) ? 3 : 0; return `<row r="${i + 1}">${Array.from({ length: strong ? cols : r.length }, (_, c) => cell(r[c] ?? null, i, c, strong)).join('')}</row>` }).join('')
    return `<worksheet xmlns="${N}"><sheetViews><sheetView workbookViewId="0">${head >= 0 ? `<pane ySplit="${head + 1}" topLeftCell="A${head + 2}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews><cols>${width.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData></worksheet>`
  }
  return zip({
    '[Content_Types].xml': types([['xl/workbook.xml', 'officedocument.spreadsheetml.sheet.main'], ['xl/styles.xml', 'officedocument.spreadsheetml.styles'], ...sheets.map((_, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, 'officedocument.spreadsheetml.worksheet']), CORE]),
    '_rels/.rels': rels([['officeDocument', 'xl/workbook.xml'], CORE_REL]), 'docProps/core.xml': core(spec.title),
    'xl/_rels/workbook.xml.rels': rels([...sheets.map((_, i): [string, string] => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${N}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/styles.xml': `<styleSheet xmlns="${N}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1E9D8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FFC9BFA8"/></top><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="3" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/></cellXfs></styleSheet>`.replaceAll('numFmtId="3"', sheets.some((s) => s.rows.some((r) => r.some((c) => typeof c === 'number' && !Number.isInteger(c)))) ? 'numFmtId="4"' : 'numFmtId="3"'),
    ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)])),
  }, spec)
}

// ---------------------------------------------------------------- PowerPoint
export interface Slide { title: string; lines: { text: string; depth: number }[]; table?: { head: string[]; rows: string[][] } }
/** "##" starts a slide. A section with too much for one slide continues on the next. */
export function slidesOf(markdown: string): { title: string; sub: string; slides: Slide[] } {
  let title = ''; let sub = ''; const slides: Slide[] = []; const cur = () => slides[slides.length - 1]
  const add = (text: string, depth = 0) => { const t = plainText(text).replace(/\s+/g, ' ').trim(); if (!t) return; if (!slides.length) { sub ||= t; return } if (cur().lines.length >= 7 || cur().table) slides.push({ title: `${cur().title.replace(/ \(continued\)$/, '')} (continued)`, lines: [] }); cur().lines.push({ text: t.length > 260 ? `${t.slice(0, 257)}…` : t, depth }) }
  for (const b of parseMarkdown(markdown)) {
    if (b.t === 'heading') { if (b.level === 1 && !title) title = plainText(b.text); else if (b.level <= 2) slides.push({ title: plainText(b.text), lines: [] }); else add(b.text) }
    else if (b.t === 'para' || b.t === 'quote' || b.t === 'math') add(b.text)
    else if (b.t === 'code') b.text.split('\n').forEach((l) => add(l))
    else if (b.t === 'list') b.items.forEach((i) => add(i.text, i.depth))
    else if (b.t === 'table') { if (!slides.length) slides.push({ title: title || 'Table', lines: [] }); const base = cur().title.replace(/ \(continued\)$/, ''); for (let i = 0; i < b.rows.length; i += 9) { if (cur().lines.length || cur().table) slides.push({ title: `${base} (continued)`, lines: [] }); cur().table = { head: b.head.map(plainText), rows: b.rows.slice(i, i + 9).map((r) => r.map(plainText)) } } }
  }
  return { title, sub, slides: slides.filter((s) => s.lines.length || s.table) }
}
export function makePptx(spec: Spec): Uint8Array {
  const deck = slidesOf(spec.markdown ?? ''); const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`
  const W = 12192000, H = 6858000; const xfrm = (l: number, t: number, w: number, h: number) => `<a:xfrm><a:off x="${l}" y="${t}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`
  const text = (t: string, size: number, o: { b?: boolean; color?: string } = {}) => `<a:r><a:rPr lang="en-US" sz="${size}"${o.b ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${o.color ?? '202124'}"/></a:solidFill></a:rPr><a:t>${x(t)}</a:t></a:r>`
  const shape = (id: number, name: string, ph: string, box: string, body: string, anchor = 't') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${box}</p:spPr><p:txBody><a:bodyPr anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`
  const tree = (inner: string) => `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FBF8F0"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:spTree></p:cSld>`
  const M = 760000; const table = (t: NonNullable<Slide['table']>) => { const w = Math.floor((W - 2 * M) / t.head.length); const row = (r: string[], head: boolean) => `<a:tr h="430000">${r.map((c) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${text(c.length > 110 ? `${c.slice(0, 107)}…` : c, 1300, { b: head })}</a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="${head ? 'F1E9D8' : 'FFFFFF'}"/></a:solidFill></a:tcPr></a:tc>`).join('')}</a:tr>`; return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${M}" y="1700000"/><a:ext cx="${w * t.head.length}" cy="${430000 * (t.rows.length + 1)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${t.head.map(() => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>${row(t.head, true)}${t.rows.map((r) => row(r, false)).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>` }
  const cover = tree(shape(2, 'Title', 'type="ctrTitle"', xfrm(M, 2100000, W - 2 * M, 1500000), `<a:p>${text(deck.title || spec.title, 4000, { b: true })}</a:p>`, 'b') + shape(3, 'Subtitle', 'type="subTitle" idx="1"', xfrm(M, 3750000, W - 2 * M, 1000000), `<a:p>${deck.sub ? text(deck.sub, 1800, { color: '755B2F' }) : '<a:endParaRPr lang="en-US"/>'}</a:p>`))
  const slide = (s: Slide) => tree(shape(2, 'Title', 'type="title"', xfrm(M, 500000, W - 2 * M, 950000), `<a:p>${text(s.title, 2800, { b: true, color: '755B2F' })}</a:p>`, 'ctr') + (s.table ? table(s.table) : shape(3, 'Content', 'idx="1"', xfrm(M, 1650000, W - 2 * M, 4500000), s.lines.map((l) => `<a:p><a:pPr marL="${285750 + l.depth * 342900}" lvl="${l.depth}" indent="-285750"><a:spcAft><a:spcPts val="800"/></a:spcAft><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>${text(l.text, s.lines.length > 5 ? 1600 : 1800)}</a:p>`).join(''))))
  const all = [cover, ...deck.slides.map(slide)]; const wrap = (s: string) => `<p:sld ${NS}>${s}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'; const line = `<a:ln w="6350">${fill}</a:ln>`; const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>'; const c = (n: string, v: string) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`
  const theme = `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Hobbay"><a:themeElements><a:clrScheme name="Hobbay">${c('dk1', '202124')}${c('lt1', 'FFFFFF')}${c('dk2', '755B2F')}${c('lt2', 'F6F3EA')}${c('accent1', '8A6D3B')}${c('accent2', 'D2796A')}${c('accent3', '5F9C7B')}${c('accent4', '5B93C9')}${c('accent5', '8E7FCF')}${c('accent6', 'B8913F')}${c('hlink', '755B2F')}${c('folHlink', '777A80')}</a:clrScheme><a:fontScheme name="Hobbay"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Hobbay"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
  return zip({
    '[Content_Types].xml': types([['ppt/presentation.xml', 'officedocument.presentationml.presentation.main'], ['ppt/slideMasters/slideMaster1.xml', 'officedocument.presentationml.slideMaster'], ['ppt/slideLayouts/slideLayout1.xml', 'officedocument.presentationml.slideLayout'], ['ppt/theme/theme1.xml', 'officedocument.theme'], ...all.map((_, i): [string, string] => [`ppt/slides/slide${i + 1}.xml`, 'officedocument.presentationml.slide']), CORE]),
    '_rels/.rels': rels([['officeDocument', 'ppt/presentation.xml'], CORE_REL]), 'docProps/core.xml': core(spec.title),
    'ppt/_rels/presentation.xml.rels': rels([['slideMaster', 'slideMasters/slideMaster1.xml'], ...all.map((_, i): [string, string] => ['slide', `slides/slide${i + 1}.xml`]), ['theme', 'theme/theme1.xml']]),
    'ppt/presentation.xml': `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${all.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="9144000"/></p:presentation>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']]),
    'ppt/slideMasters/slideMaster1.xml': `<p:sldMaster ${NS}>${tree(shape(2, 'Title', 'type="title"', xfrm(M, 500000, W - 2 * M, 950000), '<a:p><a:r><a:rPr lang="en-US"/><a:t>Title</a:t></a:r></a:p>') + shape(3, 'Text', 'type="body" idx="1"', xfrm(M, 1650000, W - 2 * M, 4500000), '<a:p><a:r><a:rPr lang="en-US"/><a:t>Text</a:t></a:r></a:p>'))}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="2800"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:otherStyle></p:txStyles></p:sldMaster>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([['slideMaster', '../slideMasters/slideMaster1.xml']]),
    'ppt/slideLayouts/slideLayout1.xml': `<p:sldLayout ${NS} type="obj">${tree(shape(2, 'Title', 'type="title"', '', '<a:p><a:endParaRPr lang="en-US"/></a:p>') + shape(3, 'Content', 'idx="1"', '', '<a:p><a:endParaRPr lang="en-US"/></a:p>'))}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    'ppt/theme/theme1.xml': theme,
    ...Object.fromEntries(all.flatMap((s, i) => [[`ppt/slides/slide${i + 1}.xml`, wrap(s)], [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['slideLayout', '../slideLayouts/slideLayout1.xml']])]])),
  }, spec)
}
