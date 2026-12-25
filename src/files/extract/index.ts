/** Checks what a file really is (by its contents, not its name) and reads it. */
import type { Content, FileKind } from '../types'
import { FileProblem, officeKind } from './office'
import { decodeText } from './text'

export { FileProblem }
const MB = 1024 * 1024
export const LIMITS = { document: 30 * MB, image: 15 * MB }
export const ACCEPT = { image: '.png,.jpg,.jpeg,.webp,.gif,.bmp', document: '.pdf,.docx,.pptx,.txt,.md', spreadsheet: '.xlsx,.csv' }
export const MIME: Record<FileKind, string> = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', csv: 'text/csv', txt: 'text/plain', md: 'text/markdown', image: 'image/png',
}
const IMAGES: [RegExp, string][] = [[/^89504e47/, 'image/png'], [/^ffd8ff/, 'image/jpeg'], [/^47494638/, 'image/gif'], [/^52494646.{8}57454250/, 'image/webp'], [/^424d/, 'image/bmp']]
const OLD: Record<string, string> = { doc: 'Word (.doc)', xls: 'Excel (.xls)', ppt: 'PowerPoint (.ppt)' }
const SUPPORTED = 'PDF, Word (.docx), Excel (.xlsx), CSV, PowerPoint (.pptx), text, Markdown and pictures'

/** Throws a FileProblem when the file can't be used. */
export function identify(name: string, bytes: Uint8Array): { kind: FileKind; mime: string } {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? ''; const hex = [...bytes.subarray(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('')
  if (!bytes.length) throw new FileProblem('This file is empty.')
  const cap = (max: number) => { if (bytes.length > max) throw new FileProblem(`This file is ${(bytes.length / MB).toFixed(1)} MB. The limit is ${max / MB} MB.`) }
  const image = IMAGES.find(([re]) => re.test(hex)); if (image) { cap(LIMITS.image); return { kind: 'image', mime: image[1] } }
  cap(LIMITS.document)
  const is = (kind: FileKind) => ({ kind, mime: MIME[kind] })
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) return is('pdf')
  if (hex.startsWith('504b0304')) {
    let kind: ReturnType<typeof officeKind> = null
    try { kind = officeKind(bytes) } catch { throw new FileProblem('This file is damaged or incomplete, so nothing could be read from it.') }
    if (kind) return is(kind)
    throw new FileProblem(`This is a zip archive, not a document. I can read ${SUPPORTED}.`)
  }
  if (hex.startsWith('d0cf11e0')) throw new FileProblem(OLD[ext] ? `This is an old ${OLD[ext]} file. Save it as .${ext}x and add it again.` : 'This file is in an old or password-protected Office format. Save it without a password in the current format and add it again.')
  if (/^(pdf|docx|xlsx|pptx|png|jpe?g|webp|gif|bmp)$/.test(ext)) throw new FileProblem(`The name says .${ext}, but the contents aren’t. The file is probably damaged.`)
  if (ext === 'csv' || ext === 'tsv') { decodeText(bytes); return is('csv') }
  if (ext === 'md' || ext === 'markdown') { decodeText(bytes); return is('md') }
  if (ext === 'txt' || ext === 'log' || ext === 'text') { decodeText(bytes); return is('txt') }
  throw new FileProblem(`I can’t read ${ext ? `.${ext} files` : 'this type of file'}. I can read ${SUPPORTED}.`)
}

function inWorker(kind: FileKind, bytes: Uint8Array, name: string, signal?: AbortSignal): Promise<Content> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    const end = () => { w.terminate(); signal?.removeEventListener('abort', stop) }
    const stop = () => { end(); reject(new DOMException('Stopped', 'AbortError')) }
    signal?.addEventListener('abort', stop)
    w.onmessage = (e: MessageEvent<{ ok: boolean; content: Content; message: string }>) => { end(); if (e.data.ok) resolve(e.data.content); else reject(new FileProblem(e.data.message)) }
    w.onerror = (e) => { end(); reject(new Error(e.message || 'the file reader could not start')) }
    w.postMessage({ kind, bytes, name })
  })
}

export async function extract(kind: FileKind, blob: Blob, name: string, onProgress?: (part: number) => void, signal?: AbortSignal): Promise<Content> {
  if (kind === 'image') return (await import('./ocr')).readImage(blob, onProgress, signal)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (kind === 'pdf') return (await import('./pdf')).readPdf(bytes, onProgress, signal)
  const content = typeof Worker === 'undefined' ? (await import('./read')).read(kind, bytes, name) : await inWorker(kind, bytes, name, signal)
  onProgress?.(1); return content
}
