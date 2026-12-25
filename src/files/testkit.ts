/** Test helper: the fixture documents, read by the app's own readers. */
import { Blob as RealBlob } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { blocksOf, linesOf } from './extract/pdf'
import { read } from './extract/read'
import type { Doc } from './analyse'
import type { ChatFile, FileKind } from './types'
import { save } from './store'

// jsdom's Blob can't be stored in the fake database (its bytes are lost); Node's own can
(globalThis as { Blob: unknown }).Blob = RealBlob
const DIR = 'e2e/fixtures/chat/'
export const bytesOf = (name: string) => new Uint8Array(readFileSync(DIR + name))
export async function pdfText(bytes: Uint8Array) {
  const d = await getDocument({ data: bytes }).promise; const pages = []; for (let i = 1; i <= d.numPages; i++) pages.push(linesOf((await (await d.getPage(i)).getTextContent()).items as never))
  return { blocks: blocksOf(pages), pages: d.numPages, warnings: [] as string[], chars: 1 }
}
export async function docOf(name: string): Promise<Doc> {
  const kind = name.split('.').pop() as FileKind; return { id: name, name, content: kind === 'pdf' ? await pdfText(bytesOf(name)) : read(kind as 'txt', bytesOf(name), name) }
}
let at = Date.now()
/** Puts a fixture in a chat as if it had been added and read. */
export async function put(conversationId: string, name: string): Promise<ChatFile> {
  const d = await docOf(name); const bytes = bytesOf(name); return save({ id: `${conversationId}-${name}`, conversationId, origin: 'upload', name, mime: '', size: bytes.length, kind: name.split('.').pop() as FileKind, hash: name, status: 'ready', content: d.content, at: ++at }, new Blob([bytes]))
}
