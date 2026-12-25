import type { Content, FileKind } from '../types'
import { FileProblem, readDocx, readPptx, readXlsx } from './office'
import { decodeText, readCsv, readText } from './text'

const DAMAGED = 'This file is damaged or incomplete, so nothing could be read from it.'
/** Everything except PDFs and pictures. Throws a FileProblem with a sentence for the person; never returns half-read content. */
export function read(kind: Exclude<FileKind, 'pdf' | 'image'>, bytes: Uint8Array, name: string): Content {
  try {
    switch (kind) {
      case 'docx': return readDocx(bytes)
      case 'xlsx': return readXlsx(bytes)
      case 'pptx': return readPptx(bytes)
      case 'csv': return readCsv(decodeText(bytes), name)
      default: return readText(decodeText(bytes), kind === 'md')
    }
  } catch (e) { throw Object.assign(new FileProblem(e instanceof FileProblem ? e.message : DAMAGED), { friendly: true }) }
}
