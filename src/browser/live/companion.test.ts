// @vitest-environment node
/** The companion against real Chromium and real (local) websites. Nothing here is scripted: every result is read back from the page or the site's own log. */
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

type El = { ref: number; role: string; name: string; value?: string; secret?: boolean; checked?: boolean; form?: number; frame?: string }
type Look = { url: string; title: string; snap: string; elements: El[]; blocks: { text: string }[]; links: { text: string; url: string; head?: boolean }[]; forms: { method: string; search: boolean; fields: { label: string }[] }[]; tables: { rows: string[][] }[]; wall?: string }
type Did = { page: Look; effect: string; added: string[]; value?: string; ok?: boolean; moved?: boolean; events: { kind: string; id?: string; text?: string }[]; fault?: { code: string; message: string } }
const load = (p: string) => import(/* @vite-ignore */ ['../../..', p].join('/'))
const ORIGIN = 'http://localhost:5173'
let site: { log: string[]; state: { broken: boolean; slow: number }; hosts: Record<string, string>; close(): Promise<void> }, c: { port: number; issue(o: string): string; renew(): void; close(): Promise<void> }, dir: string, code = '', token = ''
// the app's tests have fetch switched off so nothing can reach the internet; this talks to this computer only
const call = (path: string, body?: unknown, h: Record<string, string> = {}, until?: string) => new Promise<{ status: number; text: string; json(): Promise<any> }>((res, rej) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const r = request({ host: '127.0.0.1', port: c.port, path, method: body ? 'POST' : 'GET', headers: { origin: ORIGIN, authorization: `Bearer ${token}`, 'content-type': 'application/json', ...h } }, (m) => {
    let text = ''; const end = () => res({ status: m.statusCode!, text, json: async () => JSON.parse(text) }); m.setEncoding('utf8'); m.on('data', (d: string) => { text += d; if (until && text.includes(until)) { end(); r.destroy() } }); m.on('end', end)
  }); r.on('error', rej); r.end(body ? JSON.stringify(body) : undefined)
})
const go = async (m: Record<string, unknown>) => (await (await call('/do', { tab: 't', ...m })).json()) as Did
let at: Look; const asked: [string, RequestInit][] = []
const open = async (u: string) => { const r = await go({ cmd: 'open', url: u }); if (r.page) at = r.page; return r }
const el = (name: string | RegExp, role?: string) => { const e = at.elements.find((x) => (typeof name === 'string' ? x.name === name : name.test(x.name)) && (!role || x.role === role)); if (!e) throw new Error(`no ${name} in ${at.elements.map((x) => x.name).join(' | ')}`); return { ref: e.ref, snap: at.snap } }
const act = async (m: Record<string, unknown>) => { const r = await go(m); if (r.page) at = r.page; return r }

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hobbay-live-')); site = await (await load('e2e/fixtures/live/site.mjs')).startSites()
  c = await (await load('companion/server.mjs')).startCompanion({ port: 0, dir, hosts: site.hosts, ask: async (u: URL, i: RequestInit) => { asked.push([u.href, i]); return new Response('{"choices":[]}', { status: 200, headers: { 'content-type': 'application/json' } }) }, onCode: (x: string) => { code = x } }); token = c.issue(ORIGIN)
}, 30_000)
afterAll(async () => { await c?.close(); await site?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }, 30_000)

describe('the door', () => {
  it('answers only paired Hobbay addresses that hold the key', async () => {
    expect((await call('/hello', undefined, { origin: 'https://evil.example' })).status).toBe(403); expect((await call('/do', { cmd: 'status' }, { authorization: 'Bearer wrongwrongwrongwrongwrong' })).status).toBe(401); expect((await call('/do', { cmd: 'status' }, { origin: 'http://localhost:9999' })).status).toBe(401)
    expect(await (await call('/hello')).json()).toMatchObject({ app: 'hobbay-browser', paired: true })
  })
  it('passes an AI request on for a paired Hobbay, and to nothing but a provider address', async () => {
    const m = { url: 'https://1.1.1.1/v1/chat/completions', key: 'k-1', body: { model: 'x' } }; expect((await call('/ai', m, { authorization: 'Bearer wrongwrongwrongwrongwrong' })).status).toBe(401); const r = await call('/ai', m); expect(r.status).toBe(200); expect(asked).toHaveLength(1); expect(asked[0][1]).toMatchObject({ body: '{"model":"x"}', redirect: 'error', headers: { authorization: 'Bearer k-1' } })
    for (const url of ['http://1.1.1.1/v1/chat/completions', 'https://1.1.1.1/secrets', 'https://192.168.1.1/v1/chat/completions', 'https://127.0.0.1/v1/chat/completions']) expect((await call('/ai', { ...m, url })).status, url).toBeGreaterThanOrEqual(400); expect(asked).toHaveLength(1)
  })
  it('pairs with the shown code, once, and locks after wrong guesses', async () => {
    c.renew(); const mine = code, h = { origin: 'https://hobbay.example' }; expect((await call('/pair', { code: '000' }, h)).status).toBe(403); const r = await call('/pair', { code: `${mine.slice(0, 3)} ${mine.slice(3)}` }, h); expect(r.status).toBe(200); const t = (await r.json()).token
    expect((await (await call('/hello', undefined, { ...h, authorization: `Bearer ${t}` })).json()).paired).toBe(true); expect((await call('/pair', { code: mine }, h)).status).toBe(403); for (let i = 0; i < 5; i++) await call('/pair', { code: '1' }, h); expect((await call('/pair', { code }, h)).status).toBe(429)
  })
  it('refuses this computer and the home network', async () => { for (const url of ['http://127.0.0.1:9/', 'http://localhost/', 'http://192.168.1.1/', 'file:///c:/x', 'http://router/', 'http://[::1]/']) expect((await go({ cmd: 'open', url })).fault?.code, url).toBe('address') }, 30_000)
})

describe('a real browser', () => {
  it('opens, searches by typing, chooses from a list, and follows a result', async () => {
    await open('http://shop.test/'); expect(at.title).toBe('Kettle Shop'); expect(at.forms[0]).toMatchObject({ search: true, method: 'get' })
    const t = await act({ cmd: 'type', ...el('Search products'), text: 'kettle' }); expect(t).toMatchObject({ ok: true, value: 'kettle' }); const s = await act({ cmd: 'click', ...el('Search') }); expect(s.effect).toBe('navigated'); expect(at.title).toBe('Results for kettle'); expect(site.log).toContain('GET shop.test/search?q=kettle')
    const o = await act({ cmd: 'select', ...el('Sort by'), option: 'lowest price' }); expect(o).toMatchObject({ ok: true, effect: 'navigated' }); expect(at.links.filter((l) => l.head).map((l) => l.text)).toEqual(['Travel Kettle', 'Steel Kettle', 'Glass Kettle', 'Copper Kettle'])
    await act({ cmd: 'click', ...el('Steel Kettle') }); expect(at.url).toBe('http://shop.test/p/steel-kettle'); expect(at.tables[0].rows).toContainEqual(['Warranty', '2 years'])
    const b = await act({ cmd: 'click', ...el('Add to basket') }); expect(b).toMatchObject({ effect: 'changed', added: ['1 item in your basket'] })
    const back = await go({ cmd: 'open', url: 'http://shop.test/search?q=kettle&sort=price', how: 'back' }); expect(back.page.title).toBe('Results for kettle')
  }, 40_000)
  it('fills every kind of field and reads each one back, without sending anything', async () => {
    await open('http://shop.test/contact'); for (const [n, v] of [['Full name', 'Asha Raman'], ['Email', 'asha@home.test'], ['Message', 'Two lines\nof text'], ['Visit date', '2027-02-03']]) expect(await act({ cmd: 'type', ...el(n), text: v }), n).toMatchObject({ ok: true })
    expect(await act({ cmd: 'select', ...el('Reason'), option: 'Repair' })).toMatchObject({ value: 'Repair' }); expect(await act({ cmd: 'check', ...el('Send me news'), on: true })).toMatchObject({ value: 'on', ok: true }); expect((await go({ cmd: 'select', ...el('Reason'), option: 'Banana' })).fault?.code).toBe('option')
    expect(site.log.filter((l) => l.startsWith('POST'))).toEqual([]); await act({ cmd: 'click', ...el('Send message') }); expect(at.title).toBe('Message sent'); expect(site.log.filter((l) => l.startsWith('POST'))).toEqual(['POST shop.test/contact'])
  }, 40_000)
  it('says when nothing happened, waits for late content, and sees frames and shadow parts', async () => {
    await open('http://live.test/'); expect((await act({ cmd: 'click', ...el('Does nothing') })).effect).toBe('none'); await act({ cmd: 'click', ...el('Load orders') }); expect((await act({ cmd: 'wait', text: 'order 7 is ready' })).ok).toBe(true); expect((await act({ cmd: 'click', ...el('Open order 7') })).effect).toBe('changed')
    el('Inside shadow'); expect(at.elements.find((e) => e.name === 'Inner field')?.frame).toBe('live.test'); expect((await act({ cmd: 'type', ...el('Inner field'), text: 'x' })).ok).toBe(true); expect((await act({ cmd: 'scroll', dir: 'bottom' })).moved).toBe(true); expect((await act({ cmd: 'scroll', dir: 'down' })).moved).toBe(false)
  }, 40_000)
  it('gives a picture to the step it is in, also when it stands above the words', async () => { await open('http://steps.test/'); expect((at as unknown as { images: { alt: string; after: number }[] }).images.map((m) => [m.alt, at.blocks[m.after].text])).toEqual([['File menu', 'Open the File menu.'], ['Info', 'Click Info.']]) }, 30_000)
  it('reads what a person sees, not the words icon fonts and styles are made of', async () => { await open('http://icons.test/'); expect(at.elements.map((e) => e.name)).toEqual(['Documents', 'Reports', 'expand more', 'Sales']); expect(at.blocks.map((b) => b.text).join('|')).not.toMatch(/folder_open|celebration|zz\{/); expect(at.blocks.map((b) => b.text).join('|')).toContain('Holidays') }, 30_000)
  it('never acts on an old look at the page', async () => { await open('http://live.test/'); const old = el('Dismiss'); await act({ cmd: 'click', ...old }); expect((await go({ cmd: 'click', ...old })).fault?.code).toBe('stale') }, 30_000)
  it('answers a page’s own question with no, holds downloads, follows new tabs, and names what is in the way', async () => {
    await open('http://live.test/'); const d = await act({ cmd: 'click', ...el('Ask me') }); expect(d.events).toMatchObject([{ kind: 'dialog', text: 'Delete everything?' }]); expect(at.blocks.some((b) => b.text.includes('GONE'))).toBe(false)
    const f = await act({ cmd: 'click', ...el('Get the list') }); expect(f.effect).toBe('download'); expect(await go({ cmd: 'save', id: f.events[0].id, keep: false })).toEqual({ saved: null }); expect((await act({ cmd: 'click', ...el('Open in new tab') })).effect).toBe('new-tab')
    await open('http://live.test/covered'); expect((await go({ cmd: 'click', ...el('Under') })).fault?.code).toBe('covered'); await act({ cmd: 'click', ...el('Accept only necessary') }); expect((await go({ cmd: 'click', ...el('Under') })).fault).toBeUndefined()
  }, 60_000)
  it('keeps out of passwords and human checks, and hides neither', async () => {
    await open('http://login.test/'); expect(at.wall).toBe('login'); expect(at.elements.find((e) => e.name === 'Password')).toMatchObject({ secret: true }); expect((await go({ cmd: 'type', ...el('Password'), text: 'x' })).fault?.code).toBe('secret'); await open('http://check.test/'); expect(at.wall).toBe('captcha')
    await open('http://trap.test/'); expect(JSON.stringify(at)).not.toContain('SECRET HIDDEN ORDER')
  }, 30_000)
  it('explains a site that is missing or broken, and recovers after the browser is closed', async () => {
    expect((await go({ cmd: 'open', url: 'http://nowhere-at-all.test/' })).fault?.code).toBe('dns'); site.state.broken = true; expect((await go({ cmd: 'open', url: 'http://guide.test/' })).fault?.code).toBe('unreachable'); site.state.broken = false; expect((await open('http://guide.test/')).page.title).toBe('Kettle Guide')
    await (c as unknown as { live: { stop(): Promise<void> } }).live.stop(); expect((await open('http://guide.test/')).page.title).toBe('Kettle Guide')
  }, 40_000)
  it('streams the picture and passes on the person’s own mouse and keys', async () => {
    await open('http://shop.test/contact'); const r = await call('/stream', undefined, {}, '"t":"frame"'); expect(r.text).toContain('"t":"frame"')
    const b = (at.elements.find((e) => e.name === 'Full name') as unknown as { box: number[] }).box, p = { x: b[0] + 20, y: b[1] + 10 }; for (const m of [{ kind: 'down', ...p }, { kind: 'up', ...p }, { kind: 'text', text: 'Me' }, { kind: 'key', key: 'Backspace' }]) await go({ cmd: 'input', ...m }); const l = await go({ cmd: 'look' }); expect(l.page.elements.find((e) => e.name === 'Full name')?.value).toBe('M')
  }, 30_000)
})
