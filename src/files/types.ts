/** File Intelligence: what a file attached to (or made in) a conversation looks like once it has been read. */
export type FileKind = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'txt' | 'md' | 'pptx' | 'image'
export type Cell = string | number | boolean | null

/** One readable piece of a file and where it is, in words a person can check ("page 2", "Expenses, row 7"). */
export interface Block { ref: string; kind: 'heading' | 'para' | 'row'; text: string; section?: string }
export interface Sheet {
  name: string
  /** Every row from the top, blank ones included, so row n of the file is rows[n - 1]. */ rows: Cell[][]
  /** Formulas by cell ("B7" → "SUM(B2:B6)"). */ formulas?: Record<string, string>
}
export interface Content {
  blocks: Block[]
  sheets?: Sheet[]
  pages?: number
  /** Things the reader should know: pages with no text, formulas without a value, a shortened file. */ warnings: string[]
  chars: number
  /** Text came from a picture; `confidence` is the reader's own score, 0-100. */ ocr?: { confidence: number }
  width?: number; height?: number
}

export type Format = 'txt' | 'md' | 'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx'
/** What a created file is made from. The text form is kept so it can be revised and exported again in any format. */
export interface Spec { title: string; /** One of COLOURS; gold when absent. */ colour?: string; markdown?: string; sheets?: Sheet[]; /** Made-up example data, and labelled so. */ sample?: boolean }
export interface Version { v: number; at: number; note: string; spec: Spec }

export interface ChatFile {
  id: string
  conversationId: string
  /** The message it was sent with. Absent while it waits in the composer. */ messageId?: string
  owner?: string
  origin: 'upload' | 'generated'
  name: string; mime: string; size: number; kind: FileKind
  /** Which stored bytes belong to it; the same file added twice is kept once. */ hash: string
  status: 'reading' | 'ready' | 'failed'
  error?: string
  content?: Content
  at: number
  /** Created files only. */
  format?: Format; spec?: Spec; version?: number; versions?: Version[]; final?: boolean; updatedAt?: number
}
export const isSheet = (f: Pick<ChatFile, 'kind'>) => f.kind === 'xlsx' || f.kind === 'csv'

/** A place in a file that backs up an answer. */
export interface Source { fileId: string; name: string; ref: string; quote: string }
/** What an analysis found, kept with the answer so a report can be built from it later. */
export interface Finding { kind: 'summary' | 'answer' | 'comparison' | 'sheet' | 'cross' | 'recap'; title: string; markdown: string; files: string[] }
/** Something brought in from another conversation, and why. */
export interface Recall { conversationId: string; messageId?: string; fileId?: string; title: string; why: string }
