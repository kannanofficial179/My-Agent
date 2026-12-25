/** Reads text in pictures on this device (Tesseract). Its engine and language files are served by Hobbay itself and only downloaded the first time a picture needs reading. */
import type { Block, Content } from '../types'
import { FileProblem } from './office'

type Source = Blob | HTMLCanvasElement
const base = () => new URL(`${import.meta.env.BASE_URL}ocr/`, location.origin).href

const result = (d: { text: string; confidence: number }) => ({ lines: d.text.split('\n').map((l) => l.trim()).filter((l) => /[\p{L}\p{N}]/u.test(l)), confidence: Math.round(d.confidence) })
/** `onProgress` gets the recogniser's own measured progress, 0-1. */
export async function recognise(images: Source[], onProgress?: (part: number) => void, signal?: AbortSignal): Promise<{ lines: string[]; confidence: number }[]> {
  const { createWorker } = await import('tesseract.js')
  let at = 0
  // the library reports a part it couldn't load only to errorHandler; its own promise would wait for ever
  const start = (langs: string) => new Promise<Awaited<ReturnType<typeof createWorker>>>((resolve, reject) => {
    const failed = () => reject(new FileProblem(`The part of Hobbay that reads text in pictures couldn’t be loaded. It is downloaded the first time it is needed (about 7 MB) and works offline after that. ${navigator.onLine ? 'Try again.' : 'Connect to the internet and try again.'}`))
    createWorker(langs, 1, { workerPath: `${base()}worker.min.js`, corePath: base().replace(/\/$/, ''), langPath: base().replace(/\/$/, ''), workerBlobURL: false, errorHandler: failed, logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress?.((at + m.progress) / images.length) } }).then(resolve, failed)
  })
  let worker = await start('eng'); let tamil = false
  const stop = () => { void worker.terminate() }
  signal?.addEventListener('abort', stop)
  try {
    const out: { lines: string[]; confidence: number }[] = []
    for (; at < images.length; at++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
      let { data } = await worker.recognize(images[at])
      // English letters forced onto Tamil script score very low: read it again with both alphabets
      if (!tamil && data.confidence < 55) {
        // without the Tamil alphabet (offline, never needed before) the first reading stands, with its low score
        const second = await start('eng+tam').catch(() => null); if (!second) { out.push(result(data)); continue }
        const again = (await second.recognize(images[at])).data
        if (again.confidence > data.confidence + 5) { await worker.terminate(); worker = second; tamil = true; data = again } else await second.terminate()
      }
      out.push(result(data))
    }
    return out
  } finally { signal?.removeEventListener('abort', stop); await worker.terminate() }
}

export async function readImage(blob: Blob, onProgress?: (part: number) => void, signal?: AbortSignal): Promise<Content> {
  const bmp = await createImageBitmap(blob); const { width, height } = bmp; bmp.close()
  const [r] = await recognise([blob], onProgress, signal); const warnings: string[] = []
  // below this the "text" is mostly noise picked up from the picture, so it is not passed on as if it were read
  const readable = r.lines.length > 0 && r.confidence >= 40
  if (!readable) warnings.push(r.lines.length ? `Text in this picture is too unclear to read reliably (${r.confidence}% sure).` : 'No text was found in this picture.')
  else if (r.confidence < 70) warnings.push(`Some of this text is unclear (${r.confidence}% sure), so check it against the picture.`)
  const blocks: Block[] = readable ? r.lines.map((text, i) => ({ kind: 'para', ref: `text line ${i + 1}`, text })) : []
  return { blocks, warnings, chars: blocks.reduce((n, b) => n + b.text.length, 0), ocr: { confidence: readable ? r.confidence : 0 }, width, height }
}
