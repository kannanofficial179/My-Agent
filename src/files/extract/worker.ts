/** Reads Office and text files off the main thread, so a large one never freezes the page. */
import { read } from './read'

self.onmessage = (e: MessageEvent<{ kind: Parameters<typeof read>[0]; bytes: Uint8Array; name: string }>) => {
  try { postMessage({ ok: true, content: read(e.data.kind, e.data.bytes, e.data.name) }) }
  catch (x) { postMessage({ ok: false, problem: (x as Error)?.constructor?.name === 'FileProblem' || (x as { friendly?: boolean }).friendly, message: x instanceof Error ? x.message : String(x) }) }
}
