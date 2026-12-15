/** Compact, URL-safe encoding for pairing codes and share links: JSON → deflate (when the browser can) → base64url. */
export const b64u = {
  enc(b: Uint8Array): string { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') },
  dec(s: string): Uint8Array { const t = s.replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4)); return Uint8Array.from(bin, (c) => c.charCodeAt(0)) },
}
const canZip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined'
async function run(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer())
}
/** "z" marks a deflated body, "r" a plain one, so either kind of device can read the other's code. */
export async function pack(value: unknown): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(value))
  if (canZip()) { try { return `z${b64u.enc(await run(raw, new CompressionStream('deflate-raw')))}` } catch { /* fall through */ } }
  return `r${b64u.enc(raw)}`
}
export class CodeError extends Error {}
/** Reads a code back. Refuses anything larger than `maxBytes` once expanded, so a small code can't balloon in memory. */
export async function unpack<T = unknown>(code: string, maxBytes = 256 * 1024): Promise<T> {
  const text = code.trim()
  if (text.length < 2 || text.length > maxBytes) throw new CodeError('That code is not valid.')
  try {
    const body = b64u.dec(text.slice(1)); let raw: Uint8Array
    if (text[0] === 'z') { if (!canZip()) throw new CodeError('This browser can’t read that code.'); raw = await run(body, new DecompressionStream('deflate-raw')) }
    else if (text[0] === 'r') raw = body
    else throw new CodeError('That code is not valid.')
    if (raw.length > maxBytes) throw new CodeError('That code is too large.')
    return JSON.parse(new TextDecoder().decode(raw)) as T
  } catch (e) { throw e instanceof CodeError ? e : new CodeError('That code is not valid.') }
}
export async function sha256(data: Uint8Array | ArrayBuffer): Promise<Uint8Array> { return new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource)) }
export const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
export const randomId = (bytes = 16) => b64u.enc(crypto.getRandomValues(new Uint8Array(bytes)))
