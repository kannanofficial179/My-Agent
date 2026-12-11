/** Update flows against a stand-in website and service worker. No real browser worker runs here. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createUpdater, type Notice, type UpdaterDeps } from './updater'
import { buildNumber, fetchPublished, isNewer, type Build } from './build'
import { UpdateCard } from '@/components/UpdateCard'
import { AboutCard } from '@/components/AboutCard'

const OLD: Build = { version: '0.1.0', commit: 'aaaaaaa1', builtAt: '2026-12-01T10:00:00.000Z' }
const NEW: Build = { version: '0.1.0', commit: 'bbbbbbb2', builtAt: '2026-12-02T10:00:00.000Z' }

const json = (body: unknown, status = 200) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

class Worker extends EventTarget {
  state: ServiceWorkerState = 'installing'
  messages: unknown[] = []
  activates = true
  to(state: ServiceWorkerState) { this.state = state; this.dispatchEvent(new Event('statechange')) }
  postMessage(m: unknown) { this.messages.push(m); if (this.activates) queueMicrotask(() => this.to('activated')) }
}
class Registration extends EventTarget {
  installing: Worker | null = null
  waiting: Worker | null = null
  /** What the next update() finds: a build that downloads, one that fails, or nothing. */
  next: 'ok' | 'fails' | 'nothing' = 'ok'
  update = vi.fn(async () => {
    if (this.next === 'nothing') return this
    const w = new Worker(); this.installing = w
    setTimeout(() => { this.installing = null; if (this.next === 'ok') { this.waiting = w; w.to('installed') } else w.to('redundant') }, 1)
    return this
  })
}
class Container extends EventTarget {
  controller: object | null = {}
  reg = new Registration()
  register = vi.fn(async () => this.reg)
  getRegistration = async () => this.reg
  ready = Promise.resolve(this.reg)
}

function make(over: Partial<UpdaterDeps> = {}) {
  const sw = new Container()
  const reload = vi.fn()
  const fetcher = vi.fn(json(NEW))
  const u = createUpdater({
    current: OLD, production: true, base: '/', fetch: fetcher as unknown as typeof fetch, serviceWorker: sw as unknown as ServiceWorkerContainer,
    online: () => true, reload, now: () => Date.now(), checkTimeoutMs: 40, downloadTimeoutMs: 60, installTimeoutMs: 40, ...over,
  })
  const phases: string[] = []
  u.store.subscribe((s, p) => { if (s.phase !== p.phase) phases.push(s.phase) })
  return { u, sw, reload, fetcher, phases, state: () => u.store.getState() }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('versions', () => {
  it('compares build times, not text', () => {
    expect(isNewer(NEW, OLD)).toBe(true)
    expect(isNewer(OLD, NEW)).toBe(false)
    expect(isNewer(OLD, OLD)).toBe(false)
    expect(isNewer({ ...OLD, version: '9.9.9', commit: 'zzz' }, OLD)).toBe(false)
    expect(isNewer(NEW, { ...OLD, builtAt: '' })).toBe(false)
    expect(buildNumber(OLD)).toBe('20261201.1000')
  })
  it('asks for an uncached copy of version.json', async () => {
    const f = vi.fn(json(NEW))
    await fetchPublished({ fetch: f as unknown as typeof fetch, base: '/app/', now: 5 })
    expect(f).toHaveBeenCalledWith('/app/version.json?t=5', expect.objectContaining({ cache: 'no-store' }))
  })
})

describe('checking', () => {
  it('reports up to date and records when', async () => {
    const t = make({ fetch: json(OLD) as unknown as typeof fetch })
    await t.u.check()
    expect(t.phases).toEqual(['checking', 'up-to-date'])
    expect(t.state().lastChecked).toBeGreaterThan(0)
    expect(localStorage.getItem('hobbay-update-checked')).toBe(String(t.state().lastChecked))
  })
  it('finds a newer published build without downloading it', async () => {
    const t = make()
    await t.u.check()
    expect(t.state().phase).toBe('available')
    expect(t.state().available?.commit).toBe(NEW.commit)
    expect(t.sw.reg.update).not.toHaveBeenCalled()
  })
  it('makes one request for repeated presses', async () => {
    const t = make()
    await Promise.all([t.u.check(), t.u.check(), t.u.check()])
    expect(t.fetcher).toHaveBeenCalledTimes(1)
  })
  it('never stays on "checking" when the website does not answer', async () => {
    const t = make({ fetch: (() => new Promise<Response>(() => {})) as typeof fetch })
    await t.u.check()
    expect(t.state()).toMatchObject({ phase: 'error', error: 'The check took too long. Try again.', lastChecked: null })
  })
  it('also times out when the body never arrives', async () => {
    const t = make({ fetch: (async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) })) as unknown as typeof fetch })
    await t.u.check()
    expect(t.state().phase).toBe('error')
  })
  it.each([
    ['a web page instead of JSON', json('<!doctype html>'), /isn’t valid/],
    ['JSON without a build time', json({ version: '1' }), /isn’t valid/],
    ['no version file', json('', 404), /isn’t publishing/],
    ['a server error', json('', 503), /503/],
    ['a failed connection', async () => { throw new TypeError('offline') }, /Couldn’t reach/],
  ])('explains %s', async (_name, f, message) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = make({ fetch: f as unknown as typeof fetch })
    await t.u.check()
    expect(t.state().phase).toBe('error')
    expect(t.state().error).toMatch(message)
    expect(t.state().lastChecked).toBeNull()
  })
  it('says offline without asking, then recovers', async () => {
    let online = false
    const t = make({ online: () => online })
    await t.u.check()
    expect(t.state().phase).toBe('offline')
    expect(t.fetcher).not.toHaveBeenCalled()
    const stop = t.u.start()
    online = true; window.dispatchEvent(new Event('online'))
    await waitFor(() => expect(t.state().phase).toBe('available'))
    stop()
  })
  it('keeps quiet when a background check fails', async () => {
    const t = make({ fetch: json('', 500) as unknown as typeof fetch })
    await t.u.check({ silent: true })
    expect(t.state()).toMatchObject({ phase: 'idle', error: null })
  })
  it('announces a build once', async () => {
    const t = make(); const notices: Notice[] = []
    const stop = t.u.start((n) => notices.push(n))
    await t.u.check({ silent: true }); await t.u.check({ silent: true })
    expect(notices.filter((n) => n.kind === 'available')).toHaveLength(1)
    stop()
  })
  it('does nothing in a development build', async () => {
    const t = make({ production: false })
    t.u.start(); await t.u.check()
    expect(t.fetcher).not.toHaveBeenCalled()
    expect(t.sw.register).not.toHaveBeenCalled()
  })
})

describe('updating', () => {
  it('downloads, waits for permission, installs, then reloads once', async () => {
    const t = make()
    await t.u.check()
    await t.u.download()
    expect(t.state().phase).toBe('ready')
    expect(t.reload).not.toHaveBeenCalled()
    const w = t.sw.reg.waiting!
    await t.u.install(); await t.u.install()
    expect(w.messages).toEqual([{ type: 'SKIP_WAITING' }])
    await waitFor(() => expect(t.reload).toHaveBeenCalled(), { timeout: 1500 })
    expect(t.reload).toHaveBeenCalledTimes(1)
    expect(t.phases).toEqual(['checking', 'available', 'downloading', 'ready', 'installing', 'restarting'])
    expect(sessionStorage.getItem('hobbay-update-applying')).toBe(NEW.builtAt)
  })
  it('does not install before it is ready', async () => {
    const t = make()
    await t.u.install(); await t.u.download()
    expect(t.state().phase).toBe('idle')
    expect(t.reload).not.toHaveBeenCalled()
  })
  it.each([
    ['fails', /download failed/],
    ['nothing', /aren’t reachable yet/],
  ] as const)('reports a download that %s and does not reload', async (next, message) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = make(); t.sw.reg.next = next
    await t.u.check(); await t.u.download()
    expect(t.state().phase).toBe('error')
    expect(t.state().error).toMatch(message)
    expect(t.reload).not.toHaveBeenCalled()
  })
  it('reports a new version that never takes over', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = make()
    await t.u.check(); await t.u.download()
    t.sw.reg.waiting!.activates = false
    await t.u.install()
    expect(t.state().phase).toBe('error')
    await wait(600)
    expect(t.reload).not.toHaveBeenCalled()
  })
  it('goes straight to ready when the browser already downloaded it', async () => {
    const t = make(); const w = new Worker(); w.state = 'installed'; t.sw.reg.waiting = w
    await t.u.check()
    expect(t.state().phase).toBe('ready')
  })
  it('does not reload when another tab applied the update', async () => {
    const t = make(); const stop = t.u.start()
    t.sw.dispatchEvent(new Event('controllerchange'))
    expect(t.state().phase).toBe('ready')
    await wait(600)
    expect(t.reload).not.toHaveBeenCalled()
    stop()
  })
  it('confirms a successful restart, and flags one that stayed old', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    sessionStorage.setItem('hobbay-update-applying', NEW.builtAt)
    const notices: Notice[] = []
    make({ current: NEW }).u.start((n) => notices.push(n))()
    expect(notices.map((n) => n.kind)).toContain('updated')
    sessionStorage.setItem('hobbay-update-applying', NEW.builtAt)
    const t = make(); t.u.start()()
    expect(t.state().phase).toBe('error')
  })
  it('keeps saved data', async () => {
    localStorage.setItem('mine', 'kept')
    const t = make()
    await t.u.check(); await t.u.download(); await t.u.install()
    expect(localStorage.getItem('mine')).toBe('kept')
  })
  it('stays usable when the worker cannot be registered', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = make(); t.sw.register.mockRejectedValue(new Error('blocked'))
    const stop = t.u.start()
    await waitFor(() => expect(t.state().offlineReady).toBe(false))
    stop()
  })
})

describe('the page', () => {
  const update = () => screen.getByRole('button', { name: /^(Update|Downloading|Updating)/ }) as HTMLButtonElement
  const check = () => screen.getByRole('button', { name: /Check|Retry|Try again/ }) as HTMLButtonElement

  it('enables Update only once a newer build is confirmed', async () => {
    const t = make()
    render(<UpdateCard source={t.u} dev={false} />)
    expect(update().disabled).toBe(true)
    expect(check().disabled).toBe(false)
    fireEvent.click(check())
    expect(update().disabled).toBe(true)
    expect(check().disabled).toBe(true)
    await screen.findByText('Update available')
    expect(update().disabled).toBe(false)
    fireEvent.click(update())
    await screen.findByText('Ready to install')
    expect(update().textContent).toBe('Update now')
    expect(check().disabled).toBe(true)
  })
  it('keeps Update off when up to date, offline or after an error', async () => {
    const t = make({ fetch: json(OLD) as unknown as typeof fetch })
    render(<UpdateCard source={t.u} dev={false} />)
    await act(() => t.u.check())
    expect(screen.getByText('You’re up to date')).toBeTruthy()
    expect(update().disabled).toBe(true)
    act(() => t.u.store.setState({ phase: 'offline' }))
    expect(check().textContent).toBe('Retry when online')
    expect(update().disabled).toBe(true)
    act(() => t.u.store.setState({ phase: 'error', error: 'Nope' }))
    expect(screen.getByRole('alert').textContent).toContain('Nope')
    expect(check().disabled).toBe(false)
    expect(update().disabled).toBe(true)
  })
  it('states offline support from the real worker and opens the licences', () => {
    const t = make()
    render(<AboutCard source={t.u} />)
    act(() => t.u.store.setState({ offlineReady: false }))
    expect(screen.getByText(/Not available here/)).toBeTruthy()
    const chess = screen.getByRole('button', { name: /chess\.js/ })
    fireEvent.click(chess)
    expect(chess.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(/Jeff Hlywa/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Read the licence', hidden: true }).getAttribute('href')).toContain('LICENSE-stockfish-GPL3.txt')
  })
})
