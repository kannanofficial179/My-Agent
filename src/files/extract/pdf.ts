/** PDF text with page numbers. pdf.js does the parsing in its own worker; pages that are only a picture are read with OCR. */
import type { Block, Content } from '../types'
import { FileProblem } from './office'

interface Line { text: string; y: number; size: number; x: number }
interface Item { str: string; transform: number[]; width: number; height: number }

/** Text pieces come with positions: pieces on one height are a line, and a wide gap between them is a column break. */
export function linesOf(items: Item[]): Line[] {
  const out: (Line & { end: number })[] = []
  for (const it of items) {
    if (!it.str.trim()) continue
    const [, , c, d, x, y] = it.transform; const size = Math.hypot(c, d) || it.height || 10; const last = out[out.length - 1]
    if (last && Math.abs(last.y - y) < size * 0.4 && x >= last.end - size) {
      const gap = x - last.end
      last.text += (gap > size * 1.6 ? ' | ' : gap > size * 0.12 && !/\s$/.test(last.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str; last.end = x + it.width; last.size = Math.max(last.size, size)
    } else out.push({ text: it.str, y, size, x, end: x + it.width })
  }
  return out.map((l) => ({ text: l.text.replace(/\s+/g, ' ').trim(), y: l.y, size: l.size, x: l.x }))
}

/** Lines become headings and paragraphs, judged by letter size and spacing. */
export function blocksOf(pages: Line[][]): Block[] {
  const all = pages.flat(); if (!all.length) return []
  const bySize = new Map<number, number>(); for (const l of all) { const s = Math.round(l.size * 2) / 2; bySize.set(s, (bySize.get(s) ?? 0) + l.text.length) }
  const body = [...bySize].sort((a, b) => b[1] - a[1])[0][0]
  // the same words at the same height on most pages are a running header or footer
  const seen = new Map<string, number>(); const key = (l: Line) => `${Math.round(l.y / 4)}|${l.text.replace(/\d+/g, '#')}`
  for (const p of pages) for (const k of new Set(p.map(key))) seen.set(k, (seen.get(k) ?? 0) + 1)
  const running = (l: Line) => pages.length >= 3 && seen.get(key(l))! >= Math.max(3, pages.length * 0.6)
  const blocks: Block[] = []; let section: string | undefined
  pages.forEach((lines, p) => {
    const ref = `page ${p + 1}`; let prev: Line | undefined; let cur: Block | undefined
    for (const l of lines) {
      if (running(l) || /^(?:page )?\d+(?: (?:of|\/) \d+)?$/i.test(l.text)) continue
      const heading = l.size >= body * 1.12 && l.text.length < 120 && !l.text.includes(' | ')
      const gap = prev ? prev.y - l.y : 0
      if (heading) {
        const join = prev && cur?.kind === 'heading' && Math.abs(prev.size - l.size) < 0.6 && gap > 0 && gap < l.size * 1.5
        if (join) { cur!.text += ` ${l.text}`; cur!.section = section = cur!.text } else { section = l.text; cur = { kind: 'heading', ref, text: l.text, section }; blocks.push(cur) }
      } else {
        const own = l.text.includes(' | ') || /^(?:[•●▪–-]\s|\d{1,2}[.)]\s)/.test(l.text) || /^[^.:|]{2,40}:\s/.test(l.text)
        const join = cur?.kind === 'para' && prev && !own && gap > 0 && gap < l.size * 1.75 && Math.abs(prev.size - l.size) < 0.8
        if (join) cur!.text = /[a-z]-$/.test(cur!.text) ? cur!.text.slice(0, -1) + l.text : `${cur!.text} ${l.text}`
        else { cur = { kind: l.text.includes(' | ') ? 'row' : 'para', ref, text: l.text.replace(/^[•●▪]\s*/, ''), section }; blocks.push(cur) }
      }
      prev = l
    }
  })
  return blocks
}

const MAX_OCR_PAGES = 20
export async function readPdf(bytes: Uint8Array, onProgress?: (part: number) => void, signal?: AbortSignal): Promise<Content> {
  const pdfjs = await import('pdfjs-dist'); const { default: workerSrc } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  const task = pdfjs.getDocument({ data: bytes, useSystemFonts: true })
  const cancel = () => { void task.destroy() }
  signal?.addEventListener('abort', cancel)
  try {
    const doc = await task.promise.catch((e: { name?: string }) => {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
      throw new FileProblem(e?.name === 'PasswordException' ? 'This PDF is protected with a password. Remove the password and add it again.' : 'This PDF is damaged or incomplete, so nothing could be read from it.')
    })
    const pages: Line[][] = []; const scanned: number[] = []; const warnings: string[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
      const page = await doc.getPage(n); const lines = linesOf((await page.getTextContent()).items.filter((i) => 'str' in i) as Item[])
      if (lines.reduce((c, l) => c + l.text.length, 0) < 12) scanned.push(n)
      pages.push(lines); page.cleanup(); onProgress?.((n / doc.numPages) * (scanned.length ? 0.4 : 1))
    }
    let blocks = blocksOf(pages); let ocr: Content['ocr']
    if (scanned.length) {
      const { recognise } = await import('./ocr'); const some = scanned.slice(0, MAX_OCR_PAGES); const canvases: HTMLCanvasElement[] = []; const at: number[] = []
      for (const n of some) {
        const page = await doc.getPage(n); const ops = await page.getOperatorList(); if (!ops.fnArray.length) continue      // truly empty
        const view = page.getViewport({ scale: 2 }); const canvas = document.createElement('canvas'); canvas.width = view.width; canvas.height = view.height
        await page.render({ canvas, viewport: view }).promise; canvases.push(canvas); at.push(n)
      }
      const read = canvases.length ? await recognise(canvases, (p) => onProgress?.(0.4 + p * 0.6), signal) : []
      const good = read.map((r, i) => ({ ...r, page: at[i] })).filter((r) => r.confidence >= 40 && r.lines.length)
      if (good.length) {
        ocr = { confidence: Math.round(good.reduce((n, r) => n + r.confidence, 0) / good.length) }
        for (const r of good) blocks.push(...r.lines.map((text): Block => ({ kind: 'para', ref: `page ${r.page}`, text })))
        blocks = blocks.map((b, i) => ({ b, i })).sort((a, z) => +a.b.ref.slice(5) - +z.b.ref.slice(5) || a.i - z.i).map((x) => x.b)
        warnings.push(`${good.length === 1 ? `Page ${good[0].page} is a scan` : `${good.length} pages are scans`}, read from the picture (${ocr.confidence}% sure).`)
      }
      const blank = scanned.filter((n) => !good.some((g) => g.page === n))
      if (blank.length) warnings.push(`No readable text on page${blank.length === 1 ? '' : 's'} ${blank.slice(0, 8).join(', ')}${blank.length > 8 ? '…' : ''}.`)
    }
    onProgress?.(1)
    return { blocks, pages: doc.numPages, warnings, chars: blocks.reduce((n, b) => n + b.text.length, 0), ...(ocr ? { ocr } : {}) }
  } finally { signal?.removeEventListener('abort', cancel); void task.destroy() }
}
