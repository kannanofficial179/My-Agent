/**
 * Fetches one public video file for Hobbay, which stores it. A web page may not read files of other sites by itself, so they pass through here.
 * No cookies or sign-ins go along, every address on the way is checked, and only video comes back: a page, a program or an archive is refused.
 */
import http from 'node:http'
import https from 'node:https'
import { lookup } from 'node:dns'
import net from 'node:net'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export const MOST = 20 * 1024 ** 3
const UA = 'Mozilla/5.0 (compatible; Hobbay/1.0)'   // says what it is; some libraries turn away programs that pretend to be a browser
/** What a file is, from its own first bytes. */
export function kindOf(b) {
  const s = (a, z) => b.subarray(a, z).toString('latin1')
  if (s(4, 8) === 'ftyp' || /^(?:moov|mdat|wide|free)$/.test(s(4, 8))) return 'mp4'
  if (b.length > 3 && b.readUInt32BE(0) === 0x1a45dfa3) return 'webm'
  if (s(0, 4) === 'OggS') return 'ogg'
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'AVI ') return 'avi'
  if (b.length > 3 && (b.readUInt32BE(0) === 0x1ba || b.readUInt32BE(0) === 0x1b3)) return 'mpeg'
  return b[0] === 0x47 && b.length > 188 && b[188] === 0x47 ? 'ts' : ''
}
/** A file name with nothing in it that could lead elsewhere. */
export const plainName = (s) => (path.basename(String(s).replace(/\\/g, '/')).replace(/[<>:"/\\|?*\u0000-\u001f\u202a-\u202e]/g, '_').replace(/^\.+/, '').slice(-150)) || 'video'
function nameOf(url, headers) {
  const d = String(headers['content-disposition'] ?? ''), star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(d)?.[1], own = star ?? /filename\s*=\s*"?([^";]+)/i.exec(d)?.[1] ?? new URL(url).pathname.split('/').pop() ?? ''
  try { return plainName(decodeURIComponent(own)) } catch { return plainName(own) }
}

/** `safe` is the browser's own check of an address; `privateIp` is asked again about the very address that is connected to. */
export class Files {
  constructor({ safe, privateIp, hosts, Fault }) { Object.assign(this, { safe, privateIp, hosts, Fault }) }
  async ask(raw, headers, signal) {
    let url = String(raw)
    for (let hop = 0; hop < 7; hop++) {
      url = await this.safe(url); const u = new URL(url), test = this.hosts[u.hostname] && u.hostname.endsWith('.test') ? this.hosts[u.hostname] : null
      if (u.protocol !== 'https:' && !test) { u.protocol = 'https:'; if (u.port === '80') u.port = ''; url = u.href }
      const guard = (h, o, cb) => lookup(h, { ...o, all: true }, (e, l) => { if (e) return cb(e); if (!l.length || l.some((a) => this.privateIp(a.address))) return cb(new Error('private address')); if (o.all) cb(null, l); else cb(null, l[0].address, l[0].family) })
      const res = await new Promise((ok, no) => {
        const o = { method: 'GET', headers: { 'user-agent': UA, accept: '*/*', 'accept-encoding': 'identity', ...headers }, signal }, [host, port] = test ? test.split(':') : []
        const r = test ? http.request({ ...o, host, port: Number(port), path: u.pathname + u.search, headers: { ...o.headers, host: u.host } }, ok) : https.request(u, { ...o, ...(net.isIP(u.hostname) ? {} : { lookup: guard }) }, ok)
        r.setTimeout(45_000, () => r.destroy(new Error('timed out'))); r.on('error', no); r.end()
      }).catch((e) => { if (signal?.aborted) throw new this.Fault('stopped', 'Stopped.'); throw new this.Fault('unreachable', /timed out/.test(e.message) ? 'The website took too long to send the file.' : 'The website did not send the file.') })
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); url = new URL(res.headers.location, url).href; continue }
      return { res, url }
    }
    throw new this.Fault('redirects', 'The file keeps being redirected in a circle.')
  }
  /** What the file is, without fetching it: the first bytes, the real size, the name. */
  async probe(raw, signal) {
    const { res, url } = await this.ask(raw, { range: 'bytes=0-4095' }, signal), h = res.headers, bits = []; let n = 0
    if (res.statusCode >= 200 && res.statusCode < 300) for await (const c of res) { bits.push(c); if ((n += c.length) >= 4096) break }
    res.destroy(); const all = Number(/\/(\d+)$/.exec(h['content-range'] ?? '')?.[1]) || (res.statusCode === 200 ? Number(h['content-length']) || 0 : 0)
    return { status: res.statusCode, url, name: nameOf(url, h), type: String(h['content-type'] ?? '').split(';')[0].trim().toLowerCase(), size: all, resumes: res.statusCode === 206, kind: kindOf(Buffer.concat(bits)) }
  }
  /** Passes the bytes on as they arrive, from `from` onwards. */
  async send(raw, from, res, signal) {
    const at = Math.max(0, Math.floor(Number(from) || 0)), { res: r, url } = await this.ask(raw, at ? { range: `bytes=${at}-` } : {}, signal), h = r.headers, status = r.statusCode ?? 502
    const total = Number(/\/(\d+)$/.exec(h['content-range'] ?? '')?.[1]) || Number(h['content-length']) || 0, type = String(h['content-type'] ?? '').split(';')[0].trim().toLowerCase()
    if (total > MOST) { r.destroy(); throw new this.Fault('large', 'That file is larger than Hobbay downloads.') }
    if (status < 300 && !/^video\/|^application\/(?:octet-stream|mp4|ogg|x-matroska)$|^binary\/octet-stream$|^$/.test(type)) { r.destroy(); throw new this.Fault('kind', 'That address does not lead to a video file.') }
    const out = { 'content-type': type || 'application/octet-stream', 'x-file-url': new URL(url).href, 'access-control-expose-headers': 'content-length, content-range, etag, last-modified, retry-after, x-file-url' }; for (const k of ['retry-after', 'content-length', 'content-range', 'etag', 'last-modified']) if (h[k]) out[k] = h[k]
    if (at === 0 && status < 300) {                                                         // the real first bytes decide, not what the site calls it
      const it = r[Symbol.asyncIterator](), head = []; let n = 0; while (n < 512) { const x = await it.next(); if (x.done) break; head.push(x.value); n += x.value.length }
      const b = Buffer.concat(head); if (!kindOf(b)) { r.destroy(); throw new this.Fault('kind', 'That file is not a video, so it was not downloaded.') }
      res.writeHead(status, out); res.write(b); r.on('error', () => undefined)
      try { await pipeline(Readable.from({ [Symbol.asyncIterator]: () => it }), res) } catch { res.destroy(); r.destroy() } return
    }
    res.writeHead(status, out); r.on('error', () => res.destroy()); r.on('aborted', () => res.destroy()); r.pipe(res)
  }
}
