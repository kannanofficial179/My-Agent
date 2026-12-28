/** The browser itself: one real Chrome, Edge or Chromium with its own profile, driven through Playwright. It knows nothing about tasks; it does one thing, looks at the page, and says what really changed. */
import { chromium } from 'playwright-core'
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import net from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'
import { observe, pulse } from './inpage.mjs'
import { Files } from './file.mjs'

/** `code` is stable, `message` is safe to show. */
export class Fault extends Error { constructor(code, message) { super(message); this.code = code } }
const MAX_TABS = 12, NAV = 25_000, ACT = 8_000
/** Addresses a website has no business with: this computer and the home network. Applied by the browser to every request, also ones a page makes. */
const PRIVATE = ['localhost', '*.localhost', '*.local', '*.internal', '127.*', '10.*', '192.168.*', '169.254.*', '0.0.0.0', '[::1]', ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*`)]
const privateIp = (ip) => { if (net.isIPv6(ip)) return /^(?:::1?$|f[cd]|fe80)/i.test(ip) || /^::ffff:(?:10\.|127\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(ip); const [a, b] = ip.split('.').map(Number); return a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127 || a >= 224 }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const hash = (x) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 16)
const NET = [[/ERR_NAME_NOT_RESOLVED|ERR_ADDRESS_INVALID/, 'dns', 'That address does not exist, or can’t be opened here.'], [/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/, 'offline', 'This computer appears to be offline.'], [/ERR_CERT|ERR_SSL/, 'certificate', 'The site’s security certificate is not valid, so it was not opened.'], [/ERR_TOO_MANY_REDIRECTS/, 'redirects', 'The site keeps redirecting in a circle.'], [/ERR_CONNECTION|ERR_EMPTY_RESPONSE|ERR_FAILED|ERR_HTTP2/, 'unreachable', 'The website did not answer.'], [/ERR_ABORTED/, 'aborted', 'The page did not open. It may be a download.'], [/Timeout|timed out/i, 'slow', 'The website took too long to answer.'], [/has been closed|Target closed|crashed/i, 'closed', 'The browser tab was closed.']]
export const faultOf = (e) => { if (e instanceof Fault) return e; const m = String(e?.message ?? e), n = NET.find(([re]) => re.test(m)); return new Fault(n?.[1] ?? 'failed', n?.[2] ?? 'That did not work in the browser.') }

export class LiveBrowser {
  constructor({ dir = path.join(homedir(), '.hobbay-browser'), window = false, hosts = {}, emit = () => {} } = {}) { Object.assign(this, { dir, window, hosts, emit }); this.tabs = new Map(); this.active = null; this.size = { w: 1100, h: 760, dpr: 1 }; this.downloads = new Map(); this.watching = 0; this.name = ''; this.files = new Files({ safe: (u) => this.safe(u), privateIp, hosts, Fault }) }

  async start() { return (this.starting ??= this.launch().catch((e) => { this.starting = null; throw e })) }
  async launch() {
    const own = process.env.HOBBAY_BROWSER_PATH, profile = path.join(this.dir, 'profile'); mkdirSync(profile, { recursive: true })
    const test = Object.entries(this.hosts).filter(([h]) => h.endsWith('.test'))          // only the reserved test domain can be pointed at this computer
    const rules = [...test.map(([h, to]) => `MAP ${h} ${to}`), ...PRIVATE.map((h) => `MAP ${h} ~NOTFOUND`)].join(',')
    const opts = { headless: !this.window, viewport: null, acceptDownloads: true, permissions: [], args: [`--host-resolver-rules=${rules}`, '--no-first-run', '--no-default-browser-check', '--disable-features=Translate'], timeout: 30_000 }
    const tries = own ? [{ executablePath: own }] : [{ channel: 'chrome' }, { channel: 'msedge' }, {}]; let last
    for (const t of tries) try { this.context = await chromium.launchPersistentContext(profile, { ...opts, ...t }); this.name = t.channel === 'chrome' ? 'Chrome' : t.channel === 'msedge' ? 'Edge' : 'Chromium'; break } catch (e) { last = e; if (/ProcessSingleton|already in use|user data directory/i.test(String(e))) throw new Fault('busy', 'Hobbay’s browser is already running in another place. Close that one first.') }
    if (!this.context) { console.error(String(last?.message ?? last).split('\n')[0]); throw new Fault('no-browser', 'No Chrome or Edge was found on this computer. Install one, or run “npx playwright install chromium”.') }
    this.context.setDefaultTimeout(ACT); this.context.setDefaultNavigationTimeout(NAV)
    this.context.on('page', (p) => { if (!this.opening) this.adopt(p, crypto.randomUUID(), true) })
    this.context.on('close', () => { this.context = null; this.starting = null; this.tabs.clear(); this.active = null; this.emit({ t: 'gone' }) })
    this.blank = this.context.pages()[0] ?? null
  }
  async stop() { const c = this.context; this.context = null; await c?.close().catch(() => {}) }
  async wipe() { await this.stop(); await sleep(300); const p = path.join(this.dir, 'profile'); if (existsSync(p)) rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }

  adopt(page, id, popup = false) {
    const from = this.active, tab = { id, page, snap: null, busy: 0, queue: Promise.resolve(), events: [], loading: false, status: 0 }; this.tabs.set(id, tab)
    const say = () => this.emit({ t: 'tab', id, url: page.url(), title: tab.title ?? '', loading: tab.loading })
    page.on('request', (r) => { if (/^(?:document|xhr|fetch|script)$/.test(r.resourceType())) tab.busy++; if (r.isNavigationRequest() && r.frame() === page.mainFrame()) { tab.loading = true; say() } })
    const end = (r) => { if (/^(?:document|xhr|fetch|script)$/.test(r.resourceType())) tab.busy = Math.max(0, tab.busy - 1) }; page.on('requestfinished', end); page.on('requestfailed', end)
    page.on('response', (r) => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) tab.status = r.status() })
    page.on('framenavigated', (f) => { if (f !== page.mainFrame()) return; tab.busy = 0; tab.snap = null; void page.title().catch(() => '').then((t) => { tab.title = t; say() }) })
    page.on('domcontentloaded', () => { void page.title().catch(() => '').then((t) => { tab.title = t; tab.loading = false; say() }) }); page.on('load', () => { tab.loading = false; say() })
    // a page's own question is never answered “yes” on the person's behalf
    page.on('dialog', (d) => { tab.events.push({ kind: 'dialog', type: d.type(), text: d.message().slice(0, 300) }); void (d.type() === 'beforeunload' || d.type() === 'alert' ? d.accept() : d.dismiss()).catch(() => {}) })
    page.on('download', (d) => { const did = crypto.randomUUID(), name = path.basename(d.suggestedFilename()).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120) || 'download'; this.downloads.set(did, { d, name }); tab.events.push({ kind: 'download', id: did, name, url: d.url().slice(0, 4000) }); this.emit({ t: 'download', id: did, tab: id, name, from: new URL(d.url(), 'https://x').hostname }) })
    page.on('crash', () => { tab.events.push({ kind: 'crash' }); this.emit({ t: 'closed', id }) })
    page.on('close', () => { this.tabs.delete(id); if (this.active === id) this.active = null; this.emit({ t: 'closed', id }) })
    if (popup) { this.tabs.get(from)?.events.push({ kind: 'tab', id }); this.emit({ t: 'opened', id, from, url: page.url() }); if (this.tabs.size > MAX_TABS) void page.close().catch(() => {}); else void this.show(id).catch(() => {}) }
    return tab
  }
  async tab(id, make = false) {
    await this.start(); const have = this.tabs.get(id); if (have) return have
    if (!make) throw new Fault('closed', 'That tab is no longer open in the live browser.')
    if (this.tabs.size >= MAX_TABS) throw new Fault('tabs', 'Too many tabs are open. Close one first.')
    this.opening = true; try { const p = this.blank && !this.blank.isClosed() ? this.blank : await this.context.newPage(); this.blank = null; return this.adopt(p, id) } finally { this.opening = false }
  }
  /** One thing at a time in each tab. */
  async turn(tab, work) { const run = tab.queue.catch(() => {}).then(work); tab.queue = run.catch(() => {}); return run }

  // ---------- the picture
  async show(id) {
    const tab = await this.tab(id), old = this.tabs.get(this.active); if (old && old !== tab) await old.cdp?.send('Page.stopScreencast').catch(() => {}); this.active = id
    tab.cdp ??= await this.cast(tab); await this.fit(tab); await tab.page.bringToFront().catch(() => {}); if (this.watching) await this.roll(tab)
  }
  async cast(tab) {
    const cdp = await this.context.newCDPSession(tab.page)
    cdp.on('Page.screencastFrame', (f) => { if (this.active === tab.id) this.emit({ t: 'frame', id: tab.id, data: f.data, w: f.metadata.deviceWidth, h: f.metadata.deviceHeight }); setTimeout(() => void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}), 45) })
    return cdp
  }
  async fit(tab) { const { w, h, dpr } = this.size; await tab.cdp?.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false }).catch(() => {}) }
  async roll(tab) { const { w, h, dpr } = this.size; await tab.cdp?.send('Page.stopScreencast').catch(() => {}); await tab.cdp?.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: Math.round(w * dpr), maxHeight: Math.round(h * dpr), everyNthFrame: 1 }).catch(() => {}) }
  async watch(on) { this.watching = Math.max(0, this.watching + (on ? 1 : -1)); const t = this.tabs.get(this.active); if (!t) return; if (on) await this.show(t.id); else if (!this.watching) await t.cdp?.send('Page.stopScreencast').catch(() => {}) }
  async resize({ w, h, dpr = 1 }) { this.size = { w: Math.min(2400, Math.max(280, Math.round(w))), h: Math.min(1800, Math.max(240, Math.round(h))), dpr: Math.min(2, Math.max(1, dpr)) }; const t = this.tabs.get(this.active); if (t) { await this.fit(t); if (this.watching) await this.roll(t) } }

  // ---------- looking
  /** Waits until the page has stopped changing, or long enough. */
  async settle(tab, most = 6000) {
    const until = Date.now() + most; await tab.page.waitForLoadState('domcontentloaded', { timeout: most }).catch(() => {}); let was = '', same = 0
    while (Date.now() < until) { const now = await tab.page.evaluate(pulse).catch(() => ''); if (now && now === was && (tab.busy === 0 || same > 5) && (now.startsWith('complete') || same > 3)) { if (++same >= 2) return } else if (now !== was) same = 0; else same++; was = now; await sleep(160) }
  }
  /** Some pages load themselves again while they are being read. Then the new page is read. */
  async look(tab) {
    for (let i = 0; ; i++) try { return await this.lookOnce(tab) } catch (e) { if (i >= 3 || !/context was destroyed|frame was detached|Cannot find context/i.test(String(e?.message))) throw e; await sleep(300); await this.settle(tab, 4000) }
  }
  async lookOnce(tab) {
    const page = tab.page, main = page.mainFrame(), parts = []; let info = null
    for (const f of [main, ...page.frames().filter((x) => x !== main && /^https?:/.test(x.url())).slice(0, 8)]) try {
      if (f !== main) { const box = await (await f.frameElement()).boundingBox(); if (!box || box.width < 60 || box.height < 40) continue }
      const handle = await f.evaluateHandle(observe, { max: f === main ? 400 : 80 }), got = await handle.evaluate((x) => x.info), base = parts.reduce((n, p) => n + p.count, 0), fbase = info?.forms.length ?? 0
      parts.push({ handle, base, count: got.elements.length }); const up = (e) => ({ ...e, ref: e.ref + base, ...(e.form !== undefined ? { form: e.form + fbase } : {}) })
      if (!info) info = got; else { info.elements.push(...got.elements.map((e) => ({ ...up(e), frame: new URL(f.url()).hostname }))); info.blocks.push(...got.blocks); info.links.push(...got.links.map(up)); info.forms.push(...got.forms.map((x) => ({ ...x, fields: x.fields.map((y) => ({ ...y, ref: y.ref + base })) }))) }
    } catch (e) { if (f === main) throw e }
    const wall = await this.wall(page, info); for (const p of tab.snap?.parts ?? []) void p.handle.dispose().catch(() => {})
    const mark = hash([info.url, info.elements.map(({ box: _b, on: _o, ...e }) => e), info.blocks.map((b) => b.text)]), id = crypto.randomUUID().slice(0, 8)
    tab.snap = { id, parts, mark, url: info.url, texts: new Set(info.blocks.map((b) => b.text)), elements: info.elements }; tab.title = info.title
    return { ...info, snap: id, status: tab.status || undefined, ...(wall ? { wall } : {}) }
  }
  /** A check only a person may answer. Seen from what is really on screen. */
  async wall(page, info) {
    for (const f of page.frames()) if (/(?:recaptcha\/(?:api2|enterprise)\/(?:anchor|bframe)|hcaptcha\.com|challenges\.cloudflare\.com|arkoselabs|funcaptcha)/i.test(f.url()) && !/size=invisible/.test(f.url())) try { const b = await (await f.frameElement()).boundingBox(); if (b && b.width > 100 && b.height > 40 && b.x > -50 && b.y > -50) return 'captcha' } catch { /* gone */ }
    const text = info.blocks.slice(0, 25).map((b) => b.text).join(' ')
    if (/challenge to confirm this search was made by a human/i.test(info.blocks.map((b) => b.text).join(' ')) || info.blocks.length < 25 && /verify (?:that )?you(?:'| a|’)?re (?:a )?human|i'?m not a robot|unusual traffic from your|complete the (?:security check|captcha)|checking (?:if|your browser)/i.test(text)) return 'captcha'
    return info.elements.some((e) => e.secret && /pass/i.test(`${e.name} ${e.type ?? ''}`)) ? 'login' : undefined
  }
  async element(tab, ref, snap) {
    if (!tab.snap || snap && tab.snap.id !== snap) throw new Fault('stale', 'The page changed since it was last looked at.')
    const p = tab.snap.parts.find((x) => ref >= x.base && ref < x.base + x.count); if (!p) throw new Fault('missing', 'There is no such element on the page.')
    const h = (await p.handle.evaluateHandle((s, i) => s.els[i], ref - p.base)).asElement(); if (!h || !await h.evaluate((e) => e.isConnected)) throw new Fault('stale', 'That element is no longer on the page.')
    return { h, info: tab.snap.elements.find((e) => e.ref === ref) }
  }

  // ---------- doing
  /** Does one thing, waits for the page, looks again, and compares. `effect` is what was observed, never what was hoped for. */
  async act(tab, gone, work, most) {
    if (!tab.snap) await this.look(tab); const was = { mark: tab.snap.mark, url: tab.snap.url, texts: tab.snap.texts }; tab.events = []; if (gone()) throw new Fault('stopped', 'Stopped.')
    const extra = await work(); await sleep(60); await this.settle(tab, most)
    const page = await this.look(tab), ev = tab.events.splice(0), has = (k) => ev.some((e) => e.kind === k)
    const effect = has('download') ? 'download' : has('tab') ? 'new-tab' : page.url.replace(/#.*$/, '') !== was.url.replace(/#.*$/, '') ? 'navigated' : has('dialog') ? 'dialog' : tab.snap.mark !== was.mark || page.url !== was.url ? 'changed' : 'none'
    return { effect, page, events: ev, added: page.blocks.map((b) => b.text).filter((t) => !was.texts.has(t)).slice(0, 8), ...extra }
  }
  async safe(raw) {
    let u; try { u = new URL(raw) } catch { throw new Fault('address', 'That is not a web address.') }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Fault('address', 'Only ordinary web addresses can be opened.')
    if (this.hosts[u.hostname] && u.hostname.endsWith('.test')) { u.protocol = 'http:'; return u.href }
    if (net.isIP(u.hostname.replace(/[[\]]/g, '')) ? privateIp(u.hostname.replace(/[[\]]/g, '')) : !u.hostname.includes('.') || /\.(?:local|internal|localhost)$/.test(u.hostname)) throw new Fault('address', 'Addresses on your own network can’t be opened here.')
    const at = await lookup(u.hostname, { all: true }).catch(() => []); if (at.some((a) => privateIp(a.address))) throw new Fault('address', 'Addresses on your own network can’t be opened here.')
    return u.href
  }
  async open(tab, url, how) {
    const to = await this.safe(url), same = (a) => a.replace(/#.*$/, '').replace(/\/$/, '') === to.replace(/#.*$/, '').replace(/\/$/, ''); tab.status = 0; tab.events = []
    if (how) { await tab.page[how === 'back' ? 'goBack' : 'goForward']({ waitUntil: 'domcontentloaded' }).catch(() => null); if (same(tab.page.url())) { await this.settle(tab, 4000); return this.look(tab) } }
    const visit = () => tab.page.goto(to, { waitUntil: 'domcontentloaded' })
    try { await visit().catch((e) => { if (!/interrupted by another navigation/.test(String(e?.message))) throw e; return sleep(250).then(visit) }) } catch (e) { if (!(faultOf(e).code === 'slow' && same(tab.page.url()))) throw e }
    await this.settle(tab); let p = await this.look(tab)
    // some sites draw nothing at first, or load themselves a second time
    for (let i = 0; i < 4 && !p.blocks.length; i++) { await sleep(500); await this.settle(tab, 3000); p = await this.look(tab) }
    return p
  }
  async do(m, gone = () => false) {
    if (m.cmd === 'resize') return this.resize(m)
    if (m.cmd === 'status') return { running: !!this.context, name: this.name, tabs: [...this.tabs.values()].map((t) => ({ id: t.id, url: t.page.url(), title: t.title ?? '' })), active: this.active }
    if (m.cmd === 'wipe') { await this.wipe(); return {} }
    if (m.cmd === 'save') { const x = this.downloads.get(m.id); if (!x) throw new Fault('missing', 'That download is no longer available.'); this.downloads.delete(m.id); if (!m.keep) { await x.d.cancel().catch(() => {}); return { saved: null } } const dir = path.join(homedir(), 'Downloads'); mkdirSync(dir, { recursive: true }); const e = path.extname(x.name), b = x.name.slice(0, x.name.length - e.length); let to = path.join(dir, x.name); for (let i = 1; existsSync(to); i++) to = path.join(dir, `${b} (${i})${e}`); await x.d.saveAs(to); return { saved: to } }
    if (m.cmd === 'close') { const t = this.tabs.get(m.tab); if (t) await t.page.close().catch(() => {}); return {} }
    if (m.cmd === 'show') { await this.show(m.tab); return {} }
    if (m.cmd === 'read') {                                                   // a page of its own, out of the person's way
      await this.start(); const id = `read-${crypto.randomUUID()}`; this.opening = true; let t; try { t = this.adopt(await this.context.newPage(), id) } finally { this.opening = false }
      try { return await this.open(t, m.url) } finally { await t.page.close().catch(() => {}) }
    }
    if (m.cmd === 'probe') return this.files.probe(m.url)
    if (m.cmd === 'robots') return { ok: await this.robots(m.url) }
    const tab = await this.tab(m.tab, m.cmd === 'open')
    if (m.cmd === 'input') return this.input(tab, m)
    if (m.cmd === 'halt') { await tab.page.evaluate(() => window.stop()).catch(() => {}); return {} }
    return this.turn(tab, async () => {
      if (gone()) throw new Fault('stopped', 'Stopped.')
      const page = tab.page
      switch (m.cmd) {
        case 'open': { if (this.active !== tab.id) await this.show(tab.id); const to = await this.safe(m.url); if (m.keep && page.url().replace(/#.*$/, '') === to.replace(/#.*$/, '')) { await this.settle(tab, 2500); return { page: await this.look(tab) } } return { page: await this.open(tab, m.url, m.how) } }
        case 'reload': await page.reload({ waitUntil: 'domcontentloaded' }); await this.settle(tab); return { page: await this.look(tab) }
        case 'look': if (m.settle !== false) await this.settle(tab, 3500); return { page: await this.look(tab) }
        case 'shot': { const el = m.ref !== undefined ? (await this.element(tab, m.ref, m.snap)).h : null; return { url: page.url(), title: tab.title, ...(await page.evaluate(() => ({ w: innerWidth, h: innerHeight }))), data: (await (el ?? page).screenshot({ type: 'jpeg', quality: 78 })).toString('base64') } }
        case 'point': { const { h } = await this.element(tab, m.ref, m.snap); await h.scrollIntoViewIfNeeded().catch(() => {}); return { box: await h.boundingBox() } }
        case 'click': { const { h, info } = await this.element(tab, m.ref, m.snap); if (info?.disabled) throw new Fault('disabled', `“${info.name}” is switched off on the page.`); return this.act(tab, gone, async () => { try { await h.click({ timeout: ACT }) } catch (e) { const over = /<([^>]{1,120})>[^\n]*intercepts pointer events/.exec(String(e.message)); throw over ? new Fault('covered', 'Something on the page is covering that, such as a pop-up or cookie notice. It has to be closed first.') : /detached|not attached/.test(String(e.message)) ? new Fault('stale', 'That element is no longer on the page.') : e } }) }
        case 'type': { const { h, info } = await this.element(tab, m.ref, m.snap); if (info?.secret) throw new Fault('secret', 'Passwords, codes and card details are only ever typed by you.'); return this.act(tab, gone, async () => { const text = String(m.text).slice(0, 4000); await h.scrollIntoViewIfNeeded().catch(() => {}); try { await h.fill(text) } catch { await h.click(); await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.type(text) } const value = await h.evaluate((e) => e.value ?? e.innerText ?? ''); return { value: String(value).slice(0, 400), ok: String(value).trim() === text.trim() } }, 2500) }
        case 'select': { const { h, info } = await this.element(tab, m.ref, m.snap); return this.act(tab, gone, async () => { if (info?.role !== 'select' || !info.options) throw new Fault('kind', 'That is not a list to choose from. Press it instead.'); const want = String(m.option).toLowerCase().trim(), at = info.options.findIndex((o) => o.toLowerCase() === want), k = at >= 0 ? at : info.options.findIndex((o) => o.toLowerCase().includes(want)); if (k < 0) throw new Fault('option', `“${m.option}” is not one of the choices: ${info.options.slice(0, 12).join(', ')}.`); const set = await h.selectOption({ index: k }); return { value: info.options[k], ok: set.length === 1 } }) }
        case 'check': { const { h } = await this.element(tab, m.ref, m.snap); return this.act(tab, gone, async () => { await h.setChecked(m.on !== false).catch(() => h.click()); const on = await h.evaluate((e) => e.checked ?? e.getAttribute('aria-checked') === 'true'); return { value: on ? 'on' : 'off', ok: on === (m.on !== false) } }) }
        // every link to a video file and to a licence, also those folded away: a long page has more links than are read out
        case 'files': return page.evaluate(() => { const out = [], seen = new Set(); for (const a of document.querySelectorAll('a[href]')) { let u; try { u = new URL(a.href) } catch { continue } if (!/^https?:$/.test(u.protocol) || seen.has(u.href) || !(/\.(?:mp4|m4v|webm|mkv|ogv|avi|mov|mpe?g)$/i.test(decodeURI(u.pathname)) || /creativecommons\.org\/(?:licenses|publicdomain)\//.test(u.href))) continue; seen.add(u.href); const row = a.closest('tr,li'); out.push({ text: (a.innerText || a.textContent || a.title || '').replace(/\s+/g, ' ').trim().slice(0, 140), url: u.href, by: (row?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) }); if (out.length >= 300) break } return { links: out } })
        case 'section': return { ok: await page.evaluate((id) => { const e = document.getElementById(id); e?.scrollIntoView(); return !!e }, String(m.id)) }
        case 'key': { const k = String(m.key); if (!/^(?:Enter|Escape|Tab|Backspace|Delete|Space|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right))$/.test(k)) throw new Fault('key', `“${k.slice(0, 20)}” is not a key Bobo may press.`); return this.act(tab, gone, async () => { if (m.ref !== undefined) await (await this.element(tab, m.ref, m.snap)).h.focus(); await page.keyboard.press(k) }) }
        case 'scroll': return this.act(tab, gone, async () => { const at = await page.evaluate((d) => { const s = document.scrollingElement || document.documentElement, y = s.scrollTop; let el = s; if (s.scrollHeight - s.clientHeight < 20) for (const e of document.querySelectorAll('main,[role=main],div,section')) if (e.scrollHeight - e.clientHeight > 200 && e.clientHeight > innerHeight * .5 && /auto|scroll/.test(getComputedStyle(e).overflowY)) { el = e; break } const from = el === s ? y : el.scrollTop, to = d === 'top' ? 0 : d === 'bottom' ? el.scrollHeight : from + (d === 'up' ? -.85 : .85) * innerHeight; el.scrollTo({ top: to, behavior: 'instant' }); return [from, el.scrollTop] }, m.dir); return { moved: Math.abs(at[1] - at[0]) > 2 } }, 3000)
        case 'wait': return this.act(tab, gone, async () => { const until = Date.now() + Math.min(15_000, m.ms ?? 8000), want = String(m.text ?? '').toLowerCase(); let found = !want; while (!found && Date.now() < until && !gone()) { found = await page.evaluate((w) => (document.body?.innerText ?? '').toLowerCase().includes(w), want).catch(() => false); if (!found) await sleep(200) } return { ok: found } }, 1500)
        default: throw new Fault('unknown', 'That is not something this browser does.')
      }
    })
  }
  /** Whether a site lets automatic readers go through it page by page. Asked before reading a whole site, not before opening one page. */
  async robots(raw) {
    const u = new URL(await this.safe(raw)); this.robot ??= new Map(); let text = this.robot.get(u.origin)
    if (text === undefined) { await this.start(); this.opening = true; let p; try { p = await this.context.newPage() } finally { this.opening = false } try { const r = await p.goto(`${u.origin}/robots.txt`, { timeout: 8000 }); text = r?.ok() && !/html/.test(r.headers()['content-type'] ?? '') ? (await r.text()).slice(0, 100_000) : '' } catch { text = '' } finally { await p.close().catch(() => {}) } this.robot.set(u.origin, text) }
    let on = false, open = false, best = { n: -1, ok: true }
    for (const line of text.split(/\r?\n/)) { const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line); if (!m) continue; const k = m[1].toLowerCase(), v = m[2].trim(); if (k === 'user-agent') { on = open ? on || v === '*' : v === '*'; open = true; continue } open = false; if (!on || !v) continue; const re = new RegExp(`^${v.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\?\$$/, '$')}`); if (re.test(u.pathname + u.search) && (v.length > best.n || v.length === best.n && k === 'allow')) best = { n: v.length, ok: k === 'allow' } }
    return best.ok
  }
  /** The person's own mouse and keyboard, passed on as they are. */
  async input(tab, m) {
    const { mouse, keyboard } = tab.page
    if (m.kind === 'move') await mouse.move(m.x, m.y); else if (m.kind === 'down') { await mouse.move(m.x, m.y); await mouse.down({ button: m.button ?? 'left', clickCount: m.count ?? 1 }) } else if (m.kind === 'up') { await mouse.move(m.x, m.y); await mouse.up({ button: m.button ?? 'left', clickCount: m.count ?? 1 }) }
    else if (m.kind === 'wheel') { await mouse.move(m.x, m.y); await mouse.wheel(m.dx ?? 0, m.dy ?? 0) } else if (m.kind === 'text') await keyboard.insertText(String(m.text).slice(0, 5000)); else if (m.kind === 'key') await keyboard.press(String(m.key).slice(0, 40)).catch(() => {})
    return {}
  }
}
