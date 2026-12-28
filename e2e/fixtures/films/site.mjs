/** Small film websites for testing: a search engine, a library, a film's own site, a stranger's upload. The "film" is this project's own test clip. */
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const page = (title, body) => `<!doctype html><html lang=en><meta charset=utf-8><title>${title}</title><style>body{font:17px system-ui;padding:28px}</style>${body}`
export async function startFilmSites(root = process.cwd()) {
  const clip = readFileSync(join(root, 'e2e/fixtures/cloud/travel_video.webm')), log = [], state = { cutAt: 0, wall: false, slow: 0 }
  const hit = (u, t) => `<li><h2><a href="${u}">${t}</a></h2></li>`
  const S = {
    'find.test': (u, q) => page('Search', `<h1>Results for ${(q.get('q') ?? '').replace(/[<>&]/g, '')}</h1><ol>${hit('http://tamilrockers.test/kite', 'Kite Days 2012 HDRip download')}${hit('http://upload.test/kite', 'Kite Days free download')}${hit('http://library.test/film/kite', 'Kite Days (2012) public domain download')}${hit('http://second.test/kite', 'Kite Days free download, official copy')}${hit('https://www.hotstar.com/in/movies/city-of-gold', 'City of Gold – watch online')}${hit('http://upload.test/gold', 'City of Gold full movie free download')}${hit('http://news.test/', 'Weather today')}</ol>`),
    'library.test': (u) => u === '/film/kite' ? (state.wall ? page('Just a moment', '<h1>One more step</h1><p>Please verify you are human by completing the action below.</p>') : page('Kite Days (2012)', '<h1>Kite Days</h1><p>The film is in the public domain.</p><a href="/files/kite">Show all</a> <a href="/files/kite_days_trailer.webm">Trailer</a>')) : u === '/files/kite' ? page('Files of Kite Days', '<h1>Files</h1><a href="/get/kite_days_720p.webm">kite_days_720p.webm</a> <a href="/get/kite_days.exe">Player</a>') : null,
    'second.test': (u) => u === '/kite' ? page('Kite Days (2012)', '<h1>Kite Days</h1><p>Released under a Creative Commons Attribution licence.</p><a href="/kite_days_1080p.mp4">1080p</a> <a href="/kite_days_480p.webm">480p</a>') : null,
    'upload.test': (u) => u === '/gold' ? page('City of Gold (2019) full movie', '<h1>City of Gold</h1><p>This film is in the public domain.</p><a href="/gold.webm">Download</a>') : page('Kite Days', '<h1>Kite Days</h1><p>Free download here!</p><a href="/kite.webm">Download</a>'),
    'tamilrockers.test': () => page('Kite Days', '<a href="/kite.webm">Download</a>'), 'files.test': () => null, 'news.test': () => page('News', '<h1>Sun</h1>'),
    'inside.test': () => null,
  }
  const server = http.createServer(async (req, res) => {
    const host = String(req.headers.host).split(':')[0], u = new URL(req.url, 'http://x'); if (/favicon/.test(u.pathname)) return res.writeHead(204).end(); log.push(`${req.method} ${host}${u.pathname}${req.headers.range ? ` ${req.headers.range}` : ''}${req.headers.cookie ? ' COOKIE' : ''}`)
    if (host === 'library.test' && u.pathname.startsWith('/get/')) return res.writeHead(302, { location: `http://files.test${u.pathname}` }).end()
    if (host === 'inside.test') return res.writeHead(302, { location: 'http://127.0.0.1:1/x.webm' }).end()
    if (u.pathname.endsWith('.exe') || u.pathname === '/kite_days_1080p.mp4') return res.writeHead(200, { 'content-type': 'video/mp4' }).end(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(400_000)]))   // a program that calls itself a film
    if (u.pathname.endsWith('.webm')) {
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? ''), a = m ? Number(m[1]) : 0, z = m?.[2] ? Math.min(clip.length - 1, Number(m[2])) : clip.length - 1
      res.writeHead(m ? 206 : 200, { 'content-type': 'video/webm', etag: '"1"', 'accept-ranges': 'bytes', 'content-length': z - a + 1, ...(m ? { 'content-range': `bytes ${a}-${z}/${clip.length}` } : {}), 'content-disposition': 'attachment; filename="..\\..\\evil/kite days.webm"' })
      const part = clip.subarray(a, z + 1); if (state.cutAt && part.length > 5000) { const n = state.cutAt; state.cutAt = 0; res.write(part.subarray(0, n)); setTimeout(() => res.destroy(), 150); return }
      if (state.slow && part.length > 5000) { for (let i = 0; i < part.length && !res.destroyed; i += 65536) { res.write(part.subarray(i, i + 65536)); await new Promise((r) => setTimeout(r, state.slow)) } return res.end() }
      return res.end(part)
    }
    const html = S[host]?.(u.pathname, u.searchParams); res.writeHead(html ? 200 : 404, { 'content-type': 'text/html', 'set-cookie': 'visit=1' }).end(html ?? page('Not found', '<h1>Not found</h1>'))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const to = `127.0.0.1:${server.address().port}`
  return { log, state, clip, hosts: Object.fromEntries(Object.keys(S).map((h) => [h, to])), close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)) } }
}
