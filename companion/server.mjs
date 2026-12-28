/**
 * The companion's door. It listens on this computer only, answers only the Hobbay address it was paired with, and needs a key for
 * everything. Pairing takes a code that is shown here and typed there; a few wrong guesses replace the code.
 *   npm run browser            start it, then type the code in Hobbay
 *   npm run browser -- --window    also show the real browser window
 */
import http from 'node:http'
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Fault, LiveBrowser, faultOf } from './browser.mjs'

export const PORT = 47600, VERSION = 1
const sha = (s) => createHash('sha256').update(s).digest(), same = (a, b) => a.length === b.length && timingSafeEqual(a, b)
const here = (o) => /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(o)

export async function startCompanion({ port = PORT, dir = path.join(homedir(), '.hobbay-browser'), window = false, hosts = {}, ask = fetch, onCode = () => {} } = {}) {
  mkdirSync(dir, { recursive: true }); const file = path.join(dir, 'pairs.json'); let pairs = []; try { if (existsSync(file)) pairs = JSON.parse(readFileSync(file, 'utf8')) } catch { /* start again without pairs */ }
  const keep = () => writeFileSync(file, JSON.stringify(pairs.slice(-10)), { mode: 0o600 })
  let code = '', wrong = 0, wait = 0; const renew = () => { code = String(randomInt(0, 1_000_000)).padStart(6, '0'); wrong = 0; onCode(code) }
  const issue = (origin) => { const token = randomBytes(32).toString('base64url'); pairs = [...pairs.filter((p) => p.origin !== origin), { origin, key: sha(token).toString('hex'), at: Date.now() }]; keep(); return token }
  const streams = new Set(), emit = (e) => { const line = `${JSON.stringify(e)}\n`; for (const s of streams) if (!(e.t === 'frame' && s.writableNeedDrain)) s.write(line) }
  const live = new LiveBrowser({ dir, window, hosts, emit })

  const server = http.createServer(async (req, res) => {
    const origin = String(req.headers.origin ?? ''), at = new URL(req.url ?? '/', 'http://x').pathname, known = pairs.some((p) => p.origin === origin)
    // a website that points its own name at this computer still sends its own name here
    if (!/^(?:127\.0\.0\.1|localhost):\d+$/.test(String(req.headers.host ?? ''))) { res.writeHead(403).end(); return }
    const open = here(origin) || known || (at === '/pair' && /^https:\/\//.test(origin))
    if (open) { res.setHeader('access-control-allow-origin', origin); res.setHeader('vary', 'origin') } else { res.writeHead(403).end(); return }
    res.setHeader('cache-control', 'no-store'); res.setHeader('x-content-type-options', 'nosniff')
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-private-network': 'true', 'access-control-max-age': '600' }).end(); return }
    const send = (status, body) => { if (!res.headersSent && !res.destroyed) res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body)) }
    const token = /^Bearer (.{20,100})$/.exec(String(req.headers.authorization ?? ''))?.[1], paired = !!token && pairs.some((p) => p.origin === origin && same(Buffer.from(p.key, 'hex'), sha(token)))
    if (req.method === 'GET' && at === '/hello') return send(200, { app: 'hobbay-browser', version: VERSION, paired })
    let m = {}
    if (req.method === 'POST') { let n = 0; const c = []; try { for await (const x of req) { if ((n += x.length) > 200_000) return send(413, { code: 'large', error: 'Too large.' }); c.push(x) } m = JSON.parse(Buffer.concat(c).toString() || '{}') } catch { return send(400, { code: 'bad', error: 'Bad request.' }) } }
    if (req.method === 'POST' && at === '/pair') {
      if (Date.now() < wait) return send(429, { code: 'wait', error: 'Too many wrong codes. Wait a minute and use the new code.' })
      if (!code || !same(sha(String(m.code ?? '').replace(/\D/g, '')), sha(code))) { if (++wrong >= 5) { wait = Date.now() + 60_000; renew() } return send(403, { code: 'code', error: 'That is not the code shown by the companion.' }) }
      renew(); return send(200, { token: issue(origin) })
    }
    if (!paired) return send(401, { code: 'unpaired', error: 'Hobbay is not paired with this browser yet.' })
    if (req.method === 'GET' && at === '/stream') {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' }); res.write('{"t":"hi"}\n'); streams.add(res); void live.watch(true).catch(() => {}); const beat = setInterval(() => res.write('{"t":"beat"}\n'), 10_000)
      req.on('close', () => { clearInterval(beat); streams.delete(res); void live.watch(false).catch(() => {}) }); return
    }
    if (req.method === 'POST' && at === '/unpair') { pairs = pairs.filter((p) => p.origin !== origin); keep(); return send(200, {}) }
    // The person's own AI provider, when it takes no calls from web pages. The key passes through and is neither kept nor written down.
    if (req.method === 'POST' && at === '/ai') {
      const stop = new AbortController(); res.on('close', () => stop.abort())
      try {
        const to = new URL(String(m.url)); if (to.protocol !== 'https:' || !/\/chat\/completions$/.test(to.pathname)) return send(400, { code: 'address', error: 'Only an AI provider can be reached this way.' }); await live.safe(to.href)
        const r = await ask(to, { method: 'POST', redirect: 'error', signal: AbortSignal.any([stop.signal, AbortSignal.timeout(120_000)]), headers: { 'content-type': 'application/json', ...(typeof m.key === 'string' && m.key ? { authorization: `Bearer ${m.key}` } : {}) }, body: JSON.stringify(m.body ?? {}) })
        res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json' }); if (r.body) for await (const c of r.body) res.write(c); res.end()
      } catch { if (res.headersSent) res.destroy(); else send(502, { code: 'relay', error: 'The AI provider could not be reached.' }) }
      return
    }
    // the bytes of one public video file, for Hobbay's own download manager to store
    if (req.method === 'POST' && at === '/file') {
      const stop = new AbortController(); res.on('close', () => stop.abort())
      try { await live.files.send(m.url, m.from, res, stop.signal) } catch (e) { if (res.headersSent) res.destroy(); else { const f = faultOf(e); send(409, { fault: { code: f.code, message: f.message } }) } } return
    }
    if (req.method === 'POST' && at === '/do') {
      let left = false; res.on('close', () => { if (!res.writableEnded) left = true })
      try { return send(200, await live.do(m, () => left) ?? {}) } catch (e) { const f = faultOf(e); if (f.code === 'failed' && !(e instanceof Fault)) console.error(`[browser] ${m.cmd}: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`); return send(200, { fault: { code: f.code, message: f.message } }) }
    }
    send(404, { code: 'unknown', error: 'Not found.' })
  })
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok) })
  return { port: server.address().port, issue, renew, live, async close() { for (const s of streams) s.end(); server.closeAllConnections(); await new Promise((r) => server.close(r)); await live.stop() } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const c = await startCompanion({ window: process.argv.includes('--window'), onCode: (x) => console.log(`\n  Code for Hobbay:  ${x.slice(0, 3)} ${x.slice(3)}\n`) }).catch((e) => { console.error(e.code === 'EADDRINUSE' ? 'Hobbay’s live browser is already running.' : e.message); process.exit(1) })
  console.log('Hobbay live browser is ready.\nIn Hobbay, open Browser, choose “Turn on live browser”, and type this code.'); c.renew()
  const end = () => { void c.close().finally(() => process.exit(0)) }; process.on('SIGINT', end); process.on('SIGTERM', end)
}
