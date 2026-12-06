/** Minimal, safe ID3v2 reader (title / artist / album / cover art). Anything unreadable is simply skipped. */
export interface Tags { title?: string; artist?: string; album?: string; artwork?: string }
const MAX_ART = 90_000   // keep the stored data: URL small

function decode(bytes: Uint8Array, enc: number): string {
  try {
    const label = enc === 0 ? 'iso-8859-1' : enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : 'utf-8'
    return new TextDecoder(label).decode(bytes).replace(/\u0000+$/g, '').replace(/^﻿/, '').trim()
  } catch { return '' }
}
const synchsafe = (b: Uint8Array, o: number) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)
const toB64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }

export async function readTags(file: Blob): Promise<Tags> {
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer())
  if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return {}               // "ID3"
  const ver = head[3]; const size = synchsafe(head, 6)
  if (size <= 0 || size > 12 * 1024 * 1024 || (ver !== 3 && ver !== 4)) return {}
  const buf = new Uint8Array(await file.slice(10, 10 + size).arrayBuffer())
  const out: Tags = {}
  let p = 0
  while (p + 10 <= buf.length) {
    const id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3])
    if (!/^[A-Z0-9]{4}$/.test(id)) break
    const len = ver === 4 ? synchsafe(buf, p + 4) : (buf[p + 4] << 24) | (buf[p + 5] << 16) | (buf[p + 6] << 8) | buf[p + 7]
    const body = buf.subarray(p + 10, p + 10 + len)
    if (len <= 0 || p + 10 + len > buf.length) break
    if (id === 'TIT2') out.title = decode(body.subarray(1), body[0])
    else if (id === 'TPE1') out.artist = decode(body.subarray(1), body[0])
    else if (id === 'TALB') out.album = decode(body.subarray(1), body[0])
    else if (id === 'APIC' && !out.artwork) {
      const enc = body[0]; let i = 1; while (i < body.length && body[i] !== 0) i++
      const mime = String.fromCharCode(...body.subarray(1, i)) || 'image/jpeg'
      i += 2                                                                                // type byte after the mime terminator
      if (enc === 1 || enc === 2) { while (i + 1 < body.length && !(body[i] === 0 && body[i + 1] === 0)) i += 2; i += 2 } else { while (i < body.length && body[i] !== 0) i++; i += 1 }
      const img = body.subarray(i)
      if (img.length > 0 && img.length <= MAX_ART && /^image\/(jpeg|jpg|png|webp)$/i.test(mime.replace('image/jpg', 'image/jpeg'))) out.artwork = `data:${mime.replace('image/jpg', 'image/jpeg')};base64,${toB64(img)}`
    }
    p += 10 + len
  }
  return out
}
