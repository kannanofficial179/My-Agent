/**
 * The hands: real DOM interaction with Hobbay's running interface. Every element is checked against the allowlist
 * before it is touched, and every wait honours the stop signal.
 */
import { checkElement } from './allowlist'
import { kick } from '@/transform/manager'
import type { Ctx, Speed } from './types'

export class Stopped extends Error { constructor() { super('Stopped'); this.name = 'Stopped' } }
export class Blocked extends Error { constructor(m: string) { super(m); this.name = 'Blocked' } }
/** The page did not offer what the step needed (control missing, timeout). Safe to retry. */
export class NotFound extends Error { constructor(m: string) { super(m); this.name = 'NotFound' } }

const PACE: Record<Speed, { step: number; char: number }> = { fast: { step: 0, char: 0 }, normal: { step: 220, char: 9 }, slow: { step: 600, char: 28 } }

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((res, rej) => {
    if (signal?.aborted) return rej(new Stopped())
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); res() }, ms)
    const onAbort = () => { clearTimeout(t); rej(new Stopped()) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
export const pause = (ctx: Pick<Ctx, 'signal' | 'speed'>) => sleep(PACE[ctx.speed].step, ctx.signal)

export async function waitFor<T>(fn: () => T | null | undefined | false | Promise<T | null | undefined | false>, ctx: Pick<Ctx, 'signal'>, what: string, timeout = 5000, interval = 40): Promise<T> {
  const t0 = Date.now()
  for (;;) {
    if (ctx.signal.aborted) throw new Stopped()
    const v = await fn()
    if (v) return v
    if (Date.now() - t0 > timeout) throw new NotFound(`Timed out waiting for ${what}.`)
    await sleep(interval, ctx.signal)
  }
}

export const isVisible = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

/** An element by its accessible label (aria-label), exact, visible. */
export function byLabel(label: string, scope: ParentNode = document): HTMLElement | null {
  const want = norm(label)
  for (const el of scope.querySelectorAll<HTMLElement>('[aria-label]')) if (norm(el.getAttribute('aria-label')) === want && isVisible(el) && !el.closest('[data-control-ui]')) return el
  return null
}
/** A button (or radio/tab/link) by its visible text, or by its aria-label. */
export function byText(text: string | RegExp, scope: ParentNode = document, roles = 'button,[role=button],[role=radio],[role=tab],a[href^="#"],a[href^="/"]'): HTMLElement | null {
  const test = (s: string) => (typeof text === 'string' ? norm(s) === norm(text) : text.test(s.replace(/\s+/g, ' ').trim()))
  for (const el of scope.querySelectorAll<HTMLElement>(roles)) {
    if (el.closest('[data-control-ui]') || !isVisible(el)) continue
    if (test(el.textContent ?? '') || test(el.getAttribute('aria-label') ?? '')) return el
  }
  return null
}
export const square = (sq: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-square="${sq}"]`)

/** The blue pointer glides to the element about to be used. It lives outside the app and is removed when the run ends. */
export function movePointer(el: Element, press = false) {
  let d = document.getElementById('ctl-pointer')
  if (!d) { d = document.createElement('div'); d.id = 'ctl-pointer'; d.className = 'ctl-pointer'; d.setAttribute('data-control-ui', ''); d.setAttribute('aria-hidden', 'true'); document.body.appendChild(d) }
  const r = el.getBoundingClientRect()
  d.style.transform = `translate(${Math.round(r.left + r.width / 2)}px, ${Math.round(r.top + Math.min(r.height / 2, 24))}px)`
  d.setAttribute('data-on', '')
  if (press) { d.removeAttribute('data-press'); void d.offsetWidth; d.setAttribute('data-press', '') }
}
export const hidePointer = () => document.getElementById('ctl-pointer')?.remove()

function guard(el: Element | null): asserts el is HTMLElement {
  const v = checkElement(el)
  if (!v.ok) throw new Blocked(v.reason)
}

/** Click for real: scroll to it, mark it so the person can see what is being pressed, then press it. */
export async function click(el: Element | null, ctx: Pick<Ctx, 'signal' | 'speed' | 'border'>, border: 'active' | 'saving' | 'navigating' = 'active'): Promise<void> {
  guard(el)
  if (ctx.signal.aborted) throw new Stopped()
  ctx.border(border)
  el.scrollIntoView?.({ block: 'center', inline: 'center' })
  el.setAttribute('data-control-target', '')
  movePointer(el)
  await pause(ctx)
  try {
    movePointer(el, true); kick(.45)
    if (ctx.signal.aborted) throw new Stopped()
    ;(el as HTMLElement).click()
  } finally { setTimeout(() => el.removeAttribute('data-control-target'), 350) }
}

function setNative(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  if (el instanceof HTMLSelectElement) el.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Type into a field the way React expects (native setter + input event), a little at a time so it is visible. */
export async function typeInto(el: Element | null, text: string, ctx: Pick<Ctx, 'signal' | 'speed' | 'border'>): Promise<void> {
  guard(el)
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Blocked('That is not a text field.')
  ctx.border('typing')
  el.scrollIntoView?.({ block: 'center' })
  el.focus()
  el.setAttribute('data-control-target', '')
  movePointer(el)
  try {
    setNative(el, '')
    const per = PACE[ctx.speed].char
    if (!per) { setNative(el, text); kick(.35); return }
    const chunk = Math.max(1, Math.ceil(text.length / 160))   // long text still finishes in a few seconds
    for (let i = chunk; ; i += chunk) {
      if (ctx.signal.aborted) throw new Stopped()
      setNative(el, text.slice(0, i)); kick(.35)
      if (i >= text.length) break
      await sleep(per, ctx.signal)
    }
  } finally { el.removeAttribute('data-control-target') }
}

export async function choose(el: Element | null, value: string, ctx: Pick<Ctx, 'signal' | 'speed' | 'border'>): Promise<void> {
  guard(el)
  if (!(el instanceof HTMLSelectElement || el instanceof HTMLInputElement)) throw new Blocked('That is not a field.')
  ctx.border('typing'); setNative(el, value); await pause(ctx)
}

/** Stops links that would leave Hobbay while a run is in progress — a second line of defence behind the per-element check. */
export function installNavigationGuard(onBlock: (why: string) => void): () => void {
  const click = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a || a.closest('[data-control-ui]')) return
    const v = checkElement(a)
    if (!v.ok) { e.preventDefault(); e.stopPropagation(); onBlock(`${v.reason} (${a.getAttribute('href')})`) }
  }
  const open = window.open
  window.open = ((u?: string | URL) => { onBlock(`Opening ${String(u ?? 'a new window')} was blocked.`); return null }) as typeof window.open
  document.addEventListener('click', click, true)
  return () => { document.removeEventListener('click', click, true); window.open = open }
}
