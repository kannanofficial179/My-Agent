/**
 * Writes a PDF with selectable text. The PDF format's built-in fonts only know Western letters, so ₹ and arrows are written
 * out ("Rs.", "to") and a line in Tamil or another script is drawn by the browser and placed as a sharp picture instead.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { parseInline, parseMarkdown, type Inline } from '@/lib/markdown'
import type { Spec } from '../types'
import { colourOf } from './colour'

const PAGE = { w: 595.28, h: 841.89, m: 56 }; const INK = rgb(0.125, 0.13, 0.14), MUTED = rgb(0.45, 0.46, 0.48); const hex = (h: string) => rgb(...([0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]))
const western = (s: string) => s.replace(/₹\s?/g, 'Rs. ').replace(/→/g, 'to').replace(/−/g, '-').replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/✓/g, 'Yes').replace(/✗/g, 'No').replace(/\t/g, '    ')
interface Word { text: string; bold: boolean; italic: boolean; mono: boolean; space: boolean; br?: boolean }

export async function makePdf(spec: Spec, onProgress?: (part: number) => void): Promise<Uint8Array> {
  const c = colourOf(spec); const GOLD = hex(c.strong), LINE = hex(c.line), TINT = hex(c.tint)
  const pdf = await PDFDocument.create(); pdf.setTitle(spec.title); pdf.setCreator('Hobbay'); pdf.setProducer('Hobbay')
  const f = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold), i: await pdf.embedFont(StandardFonts.HelveticaOblique), bi: await pdf.embedFont(StandardFonts.HelveticaBoldOblique), m: await pdf.embedFont(StandardFonts.Courier) }
  let page: PDFPage = pdf.addPage([PAGE.w, PAGE.h]); let y = PAGE.h - PAGE.m
  const room = (h: number) => { if (y - h < PAGE.m + 12) { page = pdf.addPage([PAGE.w, PAGE.h]); y = PAGE.h - PAGE.m } }
  const known = new Map<string, boolean>(); const can = (s: string) => { let ok = known.get(s); if (ok === undefined) { try { f.r.encodeText(s); ok = true } catch { ok = false } known.set(s, ok) } return ok }
  const fontOf = (w: Word): PDFFont => (w.mono ? f.m : w.bold && w.italic ? f.bi : w.bold ? f.b : w.italic ? f.i : f.r)
  const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  const css = (w: Word, size: number) => `${w.italic ? 'italic ' : ''}${w.bold ? '700 ' : ''}${size}px "Nirmala UI", "Noto Sans Tamil", "Noto Sans", sans-serif`
  const measure = (w: Word, size: number) => { if (can(w.text)) return fontOf(w).widthOfTextAtSize(w.text, size); if (!ctx) return w.text.length * size * 0.6; ctx.font = css(w, size); return ctx.measureText(w.text).width }
  const split = (inl: Inline[], bold = false): Word[] => inl.flatMap((x) => x.t === 'br' ? [{ text: '', bold, italic: false, mono: false, space: false, br: true }] : western(x.v).split(/(?<=\s)(?=\S)/).filter((t) => t.trim() || t).map((t) => ({ text: t.trimEnd(), bold: bold || x.t === 'bold', italic: x.t === 'italic', mono: x.t === 'code' || x.t === 'math', space: /\s$/.test(t) })))
  /** Breaks words into lines that fit; a word longer than the line is cut. */
  const wrap = (ws: Word[], size: number, width: number): Word[][] => {
    const lines: Word[][] = [[]]; let used = 0; const gap = f.r.widthOfTextAtSize(' ', size)
    for (let w of ws) {
      if (w.br) { lines.push([]); used = 0; continue }
      let n = measure(w, size)
      if (used && used + n > width) { lines.push([]); used = 0 }
      while (n > width && w.text.length > 1) { let k = w.text.length; while (k > 1 && measure({ ...w, text: w.text.slice(0, k) }, size) > width) k--; lines[lines.length - 1].push({ ...w, text: w.text.slice(0, k), space: false }); lines.push([]); w = { ...w, text: w.text.slice(k) }; n = measure(w, size) }
      lines[lines.length - 1].push(w); used += n + (w.space ? gap : 0)
    }
    return lines
  }
  const drawn = new Map<string, Awaited<ReturnType<typeof pdf.embedPng>>>()
  const picture = async (w: Word, size: number, color: string) => {
    const key = `${css(w, size)}|${color}|${w.text}`; const old = drawn.get(key); if (old) return old
    const c = document.createElement('canvas'); const k = 4; c.width = Math.ceil(measure(w, size) * k) + 4; c.height = Math.ceil(size * 1.6 * k); const g = c.getContext('2d')!; g.scale(k, k); g.font = css(w, size); g.fillStyle = color; g.fillText(w.text, 0, size * 1.15)
    const img = await pdf.embedPng(c.toDataURL('image/png')); drawn.set(key, img); return img
  }
  const line = async (ws: Word[], x: number, base: number, size: number, color = INK, right?: number) => {
    const gap = f.r.widthOfTextAtSize(' ', size); let at = x
    if (right !== undefined) at = right - ws.reduce((n, w, i) => n + measure(w, size) + (w.space && i < ws.length - 1 ? gap : 0), 0)
    for (let i = 0; i < ws.length;) {
      // neighbours in one font are written as one piece, so the text can be searched and copied as sentences
      const w = ws[i]; let text = w.text; let j = i + 1; let width = measure(w, size)
      if (can(w.text)) { while (j < ws.length && fontOf(ws[j]) === fontOf(w) && can(ws[j].text)) { text += (ws[j - 1].space ? ' ' : '') + ws[j].text; j++ } width = fontOf(w).widthOfTextAtSize(text, size); page.drawText(text, { x: at, y: base, size, font: fontOf(w), color }) }
      else if (ctx) { const img = await picture(w, size, color === GOLD ? '#755b2f' : '#202124'); page.drawImage(img, { x: at, y: base - size * 0.45, width: img.width / 4, height: img.height / 4 }) }
      else throw new Error('This text needs a script the PDF writer can’t draw here.')
      at += width + (ws[j - 1].space ? gap : 0); i = j
    }
  }
  const flow = async (md: string, o: { size?: number; bold?: boolean; indent?: number; after?: number; color?: ReturnType<typeof rgb>; mark?: string; bar?: boolean } = {}) => {
    const size = o.size ?? 10.5, lead = size * 1.45, x = PAGE.m + (o.indent ?? 0); const lines = wrap(split(parseInline(md), o.bold), size, PAGE.w - PAGE.m - x)
    for (const [i, l] of lines.entries()) { room(lead); if (o.bar) page.drawRectangle({ x: x - 11, y: y - lead + size * 0.2, width: 2.4, height: lead, color: LINE }); if (i === 0 && o.mark) page.drawText(o.mark, { x: x - 14, y: y - size, size, font: f.r, color: GOLD }); await line(l, x, y - size, size, o.color); y -= lead }
    y -= o.after ?? 6
  }
  const blocks = parseMarkdown(spec.markdown ?? '')
  for (const [n, b] of blocks.entries()) {
    if (b.t === 'heading') { const size = b.level === 1 ? 22 : b.level === 2 ? 14.5 : 12; if (b.level > 1) y -= 8; room(size * 1.4 + 40); await flow(b.text, { size, bold: true, color: b.level === 1 ? INK : GOLD, after: b.level === 1 ? 10 : 4 }) }
    else if (b.t === 'para') await flow(b.text, { after: 7 })
    else if (b.t === 'quote') await flow(b.text, { indent: 14, bar: true, color: MUTED, after: 8 })
    else if (b.t === 'math') await flow(`\`${b.text}\``, { indent: 20 })
    else if (b.t === 'hr') { room(14); page.drawLine({ start: { x: PAGE.m, y: y - 5 }, end: { x: PAGE.w - PAGE.m, y: y - 5 }, thickness: 0.7, color: LINE }); y -= 14 }
    else if (b.t === 'code') { for (const l of b.text.split('\n')) await flow(l ? `\`${l.replace(/`/g, '´')}\`` : ' ', { size: 9, indent: 10, after: 0 }); y -= 8 }
    else if (b.t === 'list') { const count = [b.start - 1, 0, 0, 0]; for (const i of b.items) { count[i.depth]++; count.fill(0, i.depth + 1); await flow(i.text, { indent: 16 + i.depth * 16, after: 2.5, mark: b.ordered ? `${count[i.depth]}.` : '•' }) } y -= 5 }
    else if (b.t === 'table') {
      const size = 9.2, lead = size * 1.4, pad = 5, total = PAGE.w - 2 * PAGE.m
      // a column gets room by what it holds, but never less than a readable share
      const want = b.head.map((h, i) => Math.max(...[h, ...b.rows.map((r) => r[i])].map((c) => Math.min(60, c.length)), 6)); const sum = want.reduce((a, c) => a + c, 0); const min = Math.min(60, total / b.head.length); let w = want.map((c) => Math.max(min, (c / sum) * total)); const k = total / w.reduce((a, c) => a + c, 0); w = w.map((c) => c * k)
      const row = async (r: string[], head: boolean) => {
        const cells = r.map((c, i) => wrap(split(parseInline(c), head), size, w[i] - 2 * pad)); const h = Math.max(...cells.map((c) => c.length)) * lead + 2 * pad - 2
        const before = page; room(h); if (page !== before && !head) await row(b.head, true)
        if (head) page.drawRectangle({ x: PAGE.m, y: y - h, width: total, height: h, color: TINT })
        let x = PAGE.m; for (const [i, c] of cells.entries()) { for (const [j, l] of c.entries()) await line(l, x + pad, y - pad - size - j * lead + 1, size, INK, b.right[i] ? x + w[i] - pad : undefined); x += w[i] }
        page.drawLine({ start: { x: PAGE.m, y: y - h }, end: { x: PAGE.w - PAGE.m, y: y - h }, thickness: 0.6, color: LINE }); y -= h
      }
      room(60); await row(b.head, true); for (const r of b.rows) await row(r, false); y -= 12
    }
    onProgress?.((n + 1) / blocks.length)
  }
  const pages = pdf.getPages(); pages.forEach((p, i) => { const t = `Page ${i + 1} of ${pages.length}`; p.drawText(t, { x: (PAGE.w - f.r.widthOfTextAtSize(t, 8.5)) / 2, y: 30, size: 8.5, font: f.r, color: MUTED }) })
  return pdf.save()
}
