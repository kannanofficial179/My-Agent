/** Files of the open conversation: adding, reading (with real progress), removing, and picking up a read that a refresh interrupted. */
import { create } from 'zustand'
import { newId } from '@/lib/game'
import { extract, FileProblem, identify, LIMITS } from './extract'
import { blobOf, filesOf, hashOf, ownerNow, patchFile, putFile, removeFile } from './storage'
import type { ChatFile } from './types'

interface FilesState { conversationId: string | null; files: ChatFile[]; /** How much of each file being read is done, 0-1. */ progress: Record<string, number> }
export const useFiles = create<FilesState>(() => ({ conversationId: null, files: [], progress: {} }))
const jobs = new Map<string, { ctl: AbortController; done: Promise<void> }>()

const show = (f: ChatFile) => useFiles.setState((s) => (f.conversationId !== s.conversationId ? s : { files: s.files.some((x) => x.id === f.id) ? s.files.map((x) => (x.id === f.id ? f : x)) : [...s.files, f] }))
export async function save(f: ChatFile, blob?: Blob) { await putFile(f, blob); show(f); return f }
const patch = async (id: string, p: Partial<ChatFile>) => { const n = await patchFile(id, p); if (n) show(n); return n }

const why = (e: unknown) => (e instanceof FileProblem ? e.message : e instanceof DOMException && e.name === 'QuotaExceededError' ? 'There isn’t enough free space on this device to keep this file.' : `This file couldn’t be read: ${e instanceof Error ? e.message : String(e)}`)

function start(f: ChatFile, blob: Blob) {
  const ctl = new AbortController(); useFiles.setState((s) => ({ progress: { ...s.progress, [f.id]: 0 } }))
  const done = (async () => {
    try {
      const content = await extract(f.kind, blob, f.name, (p) => { if (!ctl.signal.aborted) useFiles.setState((s) => ({ progress: { ...s.progress, [f.id]: Math.max(s.progress[f.id] ?? 0, Math.min(1, p)) } })) }, ctl.signal)
      if (!ctl.signal.aborted) await patch(f.id, { status: 'ready', error: undefined, content })
    } catch (e) { if (!ctl.signal.aborted) await patch(f.id, { status: 'failed', error: why(e) }) }
    finally { jobs.delete(f.id); useFiles.setState((s) => { const progress = { ...s.progress }; delete progress[f.id]; return { progress } }) }
  })()
  jobs.set(f.id, { ctl, done })
}

/** Opens a conversation's files, and finishes reading any that a refresh interrupted. */
export async function openFiles(conversationId: string | null) {
  const files = conversationId ? await filesOf(conversationId) : []; useFiles.setState({ conversationId, files })
  for (const f of files) if (f.status === 'reading' && !jobs.has(f.id)) { const b = await blobOf(f); if (b) start(f, b); else await patch(f.id, { status: 'failed', error: 'Adding this file was interrupted. Add it again.' }) }
}

export async function addFiles(conversationId: string, list: File[]): Promise<ChatFile[]> {
  const out: ChatFile[] = []
  for (const file of list) {
    const base: ChatFile = { id: newId(), conversationId, origin: 'upload', name: file.name || 'Pasted picture.png', mime: file.type, size: file.size, kind: 'txt', hash: '', status: 'reading', at: Date.now() + out.length, ...(ownerNow() ? { owner: ownerNow() } : {}) }
    try {
      // checked before it is loaded, so a huge file can't fill the memory first
      if (file.size > LIMITS.document) throw new FileProblem(`This file is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${LIMITS.document / 1048576} MB.`)
      const bytes = new Uint8Array(await file.arrayBuffer()); const { kind, mime } = identify(base.name, bytes); const hash = await hashOf(bytes)
      const twin = useFiles.getState().files.find((f) => f.hash === hash && !f.messageId && f.conversationId === conversationId); if (twin) { out.push(twin); continue }
      const f = await save({ ...base, kind, mime, hash }, new Blob([bytes], { type: mime })); start(f, new Blob([bytes], { type: mime })); out.push(f)
    } catch (e) { const f: ChatFile = { ...base, status: 'failed', error: why(e) }; show(f); out.push(f) }          // shown, not stored: there is nothing to keep
  }
  return out
}
export async function dropFile(id: string) { jobs.get(id)?.ctl.abort(); jobs.delete(id); await removeFile(id); useFiles.setState((s) => ({ files: s.files.filter((f) => f.id !== id) })) }
/** Waits until these files are read (or failed), or until `signal` stops the wait. */
export async function whenRead(ids: string[], signal?: AbortSignal) {
  const all = Promise.all(ids.map((id) => jobs.get(id)?.done))
  await (signal ? Promise.race([all, new Promise((r) => signal.addEventListener('abort', r, { once: true }))]) : all)
}
export const retryRead = async (f: ChatFile) => { const b = await blobOf(f); if (b) { const n = await patch(f.id, { status: 'reading', error: undefined }); if (n) start(n, b) } }
export const attach = async (ids: string[], messageId: string) => { for (const id of ids) { if (await patch(id, { messageId })) continue; const f = useFiles.getState().files.find((x) => x.id === id); if (f) await save({ ...f, messageId }) } }
