/**
 * Questions about the screen itself: "where is the theme option here", "what is this page", "what can I do on this screen".
 * It reads what is really rendered, so the answer is about the page the person is looking at, and it can point to the thing
 * ("Show me") or take them to the page that has it ("Take me there"). Asking where something is never changes anything.
 */
import { SECTIONS } from '@/settings/sections'
import type { Reply } from '../dialogue'
import { currentLocation, go } from '../nav'
import type { PageContext } from './context'

const say = (text: string, chips?: string[]): Reply => ({ text, source: 'local', ok: true, chips })

const normal = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\bwhere's\b|\bwheres\b/g, 'where is').replace(/\bwhat's\b|\bwhats\b/g, 'what is').replace(/\bcan't\b|\bcant\b/g, 'cannot').replace(/[?!.,"“”]+/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^(?:(?:hey|hi|ok|okay|so|bro|bobo|please|pls|can you|could you|tell me) )+/, '').replace(/(?: (?:bro|bobo|da|please|pls))+$/, '')
  .replace(/\b(?:indha|inda)\b/g, 'intha').replace(/\b(?:inge|ingae|ingu)\b/g, 'inga')

// ---------------------------------------------------------------- what is being asked
const THIS = String.raw`(?:this|the current|my current|current|intha)`
const SCREEN = String.raw`(?:page|screen|tab|view)`
const HERE_WORDS = new RegExp(String.raw`(?:\b(?:in|on|at|inside) ${THIS} ${SCREEN}\b|\bintha ${SCREEN}(?: ?(?:la|le|il))?\b|\bright here\b|\b(?:in |on )?here\b|\binga\b)`, 'g')

const ABOUT: RegExp[] = [
  new RegExp(`^what is (?:${THIS} ${SCREEN}|the ${SCREEN})(?: about| for)?$`),
  /^(?:what is (?:the |my )?)?current (?:page|screen)$/,
  /^(?:which|what) (?:page|screen|tab) (?:am i (?:in|on|at)|is this)(?: now)?$/,
  /^where am i(?: now)?$/,
  /^what (?:can|do|should) i do (?:here|(?:in|on) (?:this|the current) (?:page|screen))$/,
  new RegExp(`^(?:explain|describe|about|help(?: me)?(?: with| in| on)?|how (?:do|can) i use|how to use) ${THIS} ${SCREEN}$`),
  new RegExp(`^(?:what is|what are the options|options|what options are)(?: there)? (?:here|(?:in|on) ${THIS} ${SCREEN})$`),
  /^help(?: me)? here$/,
  /^(?:idhu|ithu|idu) enna(?: (?:page|screen))?$/,
  /^(?:intha (?:page|screen)(?: ?(?:la|le|il))?|inga) enna(?: panna(?:lam| mudiyum)?| irukku| iruku)?$/,
]

interface Asked { query: string; /** They said "here" or "this screen". */ here: boolean }
function whereAsked(t: string): Asked | null {
  const here = new RegExp(HERE_WORDS.source).test(t)
  const s = t.replace(HERE_WORDS, ' ').replace(/\s+/g, ' ').trim()
  const m = /^where (?:is|are|can i (?:find|see|get|change|open)|do i (?:find|see|change|open)|to (?:find|change|see)|i can (?:find|change|see)) (.+)$/.exec(s)
    ?? /^(?:i )?(?:cannot|unable to) (?:find|see) (.+)$/.exec(s)
    ?? /^(?:show me where (?:is |to find |i can find )?|locate )(.+?)(?: is)?$/.exec(s)
    ?? /^(.+?) (?:enga|yenga)(?: irukku| iruku| irukkudhu)?$/.exec(s)
    ?? /^(?:enga|yenga) (.+?)(?: irukku| iruku)?$/.exec(s)
    ?? (here ? /^(?:is there|do (?:we|you|i) have|how (?:do|can) i|how to|find|show me|which is|i (?:want|need)(?: to find)?) (.+)$/.exec(s) : null)
  return m ? { query: m[1], here } : null
}

// ---------------------------------------------------------------- matching words to what is on screen
const FILLER = new Set('a an the my your option options setting settings button btn menu icon section feature place located is are it to for of in on at this that page screen tab current find change see open get i can do any some one box bar'.split(' '))
const SAME: string[][] = [
  ['theme', 'appearance', 'personalize', 'personalise', 'dark', 'light', 'colour', 'color', 'mode'],
  ['add', 'new', 'create', 'make'], ['delete', 'remove', 'clear'], ['search', 'find'], ['edit', 'rename'],
  ['notification', 'alert', 'notify'], ['backup', 'export', 'restore'], ['lock', 'privacy', 'pin', 'password', 'fingerprint'],
  ['song', 'music', 'track'], ['video', 'streaming', 'movie'], ['profile', 'account', 'name'], ['sound', 'volume', 'audio'],
  ['task', 'todo'], ['done', 'completed', 'finished'], ['bot', 'bobo', 'assistant'], ['language', 'voice'], ['update', 'version'],
]
const stem = (w: string) => (w.length > 3 ? w.replace(/(?:es|s)$/, '').replace(/e$/, '') : w)
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').split(' ').filter(Boolean)
const keywords = (q: string) => words(q).filter((w) => !FILLER.has(w))

/** 0 when the text doesn't cover every word asked for; higher is a closer match. */
function score(asked: string[], name: string, extra = ''): number {
  const inName = words(name).map(stem), inExtra = words(extra).map(stem)
  const has = (list: string[], w: string) => list.some((x) => x === w || (w.length >= 4 && x.startsWith(w)))
  let total = 0
  for (const raw of asked) {
    const w = stem(raw), alike = (SAME.find((g) => g.some((x) => stem(x) === w)) ?? []).map(stem)
    const s = has(inName, w) ? 12 : has(inExtra, w) ? 7 : alike.some((a) => has(inName, a)) ? 5 : alike.some((a) => has(inExtra, a)) ? 3 : 0
    if (!s) return 0
    total += s
  }
  return total - Math.min(2, inName.length / 10)
}

// ---------------------------------------------------------------- what is on screen
interface Item { el: HTMLElement; name: string; extra: string; heading: boolean }
function onScreen(): Item[] {
  const root = document.getElementById('main'); if (!root) return []
  const out: Item[] = []
  for (const el of root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, button, a[href], label, summary, input, select, textarea, [role=tab], [role=radio], [role=switch]')) {
    if (!el.getClientRects().length || el.closest('[aria-hidden="true"], [hidden]')) continue
    const lines = (el.innerText ?? el.textContent ?? '').split('\n').map((x) => x.trim()).filter(Boolean)
    const label = el.getAttribute('aria-label') ?? ''
    const name = (lines[0] || label || el.getAttribute('placeholder') || '').trim()
    if (!name || name.length > 90) continue
    out.push({ el, name, extra: `${label} ${lines.slice(1).join(' ')} ${el.getAttribute('placeholder') ?? ''}`.slice(0, 240), heading: /^H\d$/.test(el.tagName) })
  }
  return out
}
function best(asked: string[], items: Item[]): { item: Item; score: number } | null {
  let top: { item: Item; score: number } | null = null
  for (const item of items) {
    const s = score(asked, item.name, item.extra)
    if (s > 0 && (!top || s > top.score)) top = { item, score: s }
  }
  return top
}

function whereabouts(el: HTMLElement): string {
  const top = el.getBoundingClientRect().top + window.scrollY, h = window.innerHeight || 800
  const spot = top < h * 0.35 ? 'near the top' : top < h ? 'in the middle of the page' : 'further down the page'
  let under = ''
  for (const head of document.querySelectorAll<HTMLElement>('#main h2, #main h3')) {
    if (head === el || el.contains(head)) continue
    if (head.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) under = (head.innerText ?? head.textContent ?? '').trim()
  }
  return under && under.length < 40 ? `${spot}, under “${under}”` : spot
}

// ---------------------------------------------------------------- the rest of the app
const PLACES: { label: string; path: string; also: string }[] = [
  { label: 'Home', path: '/', also: '' }, { label: 'Games', path: '/games', also: 'chess sudoku puzzles' }, { label: 'Music', path: '/music', also: 'songs playlists' },
  { label: 'Tasks', path: '/tasks', also: 'to-do todo' }, { label: 'Completed tasks', path: '/tasks?f=done', also: '' },
  { label: 'Progress', path: '/progress', also: 'stats' }, { label: 'Progress → Rules', path: '/progress?tab=rules', also: 'habits' },
  { label: 'Progress → People', path: '/progress?tab=people', also: 'contacts' }, { label: 'Progress → Plan', path: '/progress?tab=plan', also: 'life plan' },
  { label: 'Notes', path: '/notes', also: '' }, { label: 'Calendar', path: '/calendar', also: 'events' }, { label: 'Automations', path: '/workflows', also: 'workflows' },
  { label: 'Nutrition', path: '/nutrition', also: 'food diet meal water calories protein diary weight' }, { label: 'Driving Mode', path: '/drive', also: 'car speed speedometer trip road' }, { label: 'Cloud', path: '/cloud', also: 'photos videos upload storage albums' }, { label: 'Share', path: '/share', also: 'send files qr' }, { label: 'Browser', path: '/browser', also: 'web internet websites bookmarks tabs' }, { label: 'Streaming', path: '/streaming', also: 'videos movies' }, { label: 'Settings', path: '/settings', also: '' },
]
function elsewhere(asked: string[]): { label: string; path: string } | null {
  let top: { label: string; path: string; score: number } | null = null
  const offer = (label: string, path: string, s: number) => { if (s > 0 && (!top || s > top.score)) top = { label, path, score: s } }
  for (const p of PLACES) offer(p.label, p.path, score(asked, p.label, p.also))
  for (const sec of SECTIONS) {
    offer(`Settings → ${sec.label}`, `/settings?s=${sec.id}`, score(asked, sec.label, sec.hint))
    for (const f of sec.find) offer(`Settings → ${sec.label}`, `/settings?s=${sec.id}`, score(asked, f) - 0.5)
  }
  return top
}

// ---------------------------------------------------------------- pointing at it
let pending: { asked: string[]; path?: string; at: number } | null = null
const FRESH = 10 * 60_000
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

function highlight(el: HTMLElement) {
  el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  const { outline, outlineOffset, borderRadius } = el.style
  el.style.outline = '3px solid var(--accent)'; el.style.outlineOffset = '3px'
  if (!getComputedStyle(el).borderRadius || getComputedStyle(el).borderRadius === '0px') el.style.borderRadius = '10px'
  el.setAttribute('data-bobo-points', '')
  setTimeout(() => { Object.assign(el.style, { outline, outlineOffset, borderRadius }); el.removeAttribute('data-bobo-points') }, 3500)
}
async function point(asked: string[], waitMs: number): Promise<boolean> {
  for (const t0 = Date.now(); ;) {
    const hit = best(asked, onScreen())
    if (hit) { highlight(hit.item.el); return true }
    if (Date.now() - t0 >= waitMs) return false
    await pause(120)
  }
}
const closeChat = () => window.dispatchEvent(new Event('close-assistant'))

// ---------------------------------------------------------------- answers
const PURPOSE: Record<string, string> = {
  home: 'This is your day at a glance: tasks, reminders, alarms, notes and quick actions.', tasks: 'This is your to-do list. You can add tasks, tick them off, search and edit them.',
  notes: 'This is where you write and keep notes.', calendar: 'This shows your events, tasks and reminders by date.', music: 'This is your music: play songs, search, and make playlists.',
  streaming: 'This is where you save and watch videos.', progress: 'This shows how you’re doing: tasks, focus time, games, plus your rules, people and plan.',
  settings: 'This is where you change how the app looks and works.', automations: 'This is where you set things to happen by themselves, like a morning reminder.', games: 'This is where you play chess, puzzles and brain games.',
}
function about(page: PageContext): Reply {
  const query = new URLSearchParams(currentLocation().split('?')[1] ?? '')
  const section = page.module === 'settings' ? SECTIONS.find((s) => s.id === query.get('s')) : undefined
  const title = section ? `Settings → ${section.label}` : page.pageTitle
  const what = section ? `Here you’ll find: ${section.find.slice(0, 8).join(', ')}.` : PURPOSE[page.module] ?? ''
  const seen = [...new Set(onScreen().filter((i) => i.name.length >= 3 && i.name.length <= 40 && !/^\d/.test(i.name)).map((i) => i.name))].slice(0, 7)
  return say([`You’re on ${title}.`, what, seen.length ? `On this screen I can see:\n${seen.map((x) => `• ${x}`).join('\n')}` : '', 'Ask me “where is …” and I’ll point to it.'].filter(Boolean).join('\n\n'))
}

function find(q: Asked, page: PageContext): Reply | null {
  const asked = keywords(q.query)
  if (!asked.length || asked.length > 6) return null
  const thing = asked.join(' ')
  const query = new URLSearchParams(currentLocation().split('?')[1] ?? '')
  const items = onScreen()
  // "completed tasks" while on Tasks: the page's own name doesn't have to appear on the button
  const own = words(page.pageTitle).map(stem), less = asked.filter((w) => !own.includes(stem(w)))
  const here = best(asked, items) ?? (less.length && less.length < asked.length ? best(less, items) : null)

  // the Settings home lists sections; most things people ask for are one tap inside one of them
  if (page.module === 'settings' && !query.get('s') && (!here || !(here.item.el.matches('input') || SECTIONS.some((x) => x.label === here.item.name)))) {
    for (const sec of SECTIONS) {
      const inside = sec.find.map((name) => ({ name, s: score(asked, name) })).sort((a, b) => b.s - a.s)[0]
      const row = items.find((i) => i.name === sec.label)
      if (row && inside?.s >= 12 * asked.length - 2) {
        pending = { asked: keywords(sec.label), at: Date.now() }
        return say(`It’s on this screen, inside “${sec.label}” (${whereabouts(row.el)}). Tap ${sec.label} and you’ll see “${inside.name}”.`, ['Show me'])
      }
    }
  }
  if (here) {
    pending = { asked: best(asked, items) ? asked : less, at: Date.now() }
    return say(`Yes, it’s on this screen. Look for “${here.item.name}”, ${whereabouts(here.item.el)}.`, ['Show me'])
  }
  const other = elsewhere(asked)
  if (other && other.path !== currentLocation()) {
    pending = { asked, path: other.path, at: Date.now() }
    return say(`That isn’t on this screen (you’re on ${page.pageTitle}). You’ll find it in ${other.label}.`, ['Take me there'])
  }
  if (!q.here) return null                                  // "where is Paris" is not about the app
  pending = null
  const seen = [...new Set(items.filter((i) => !i.heading && i.name.length <= 40).map((i) => i.name))].slice(0, 6)
  return say(`I can’t see “${thing}” on this screen.${seen.length ? ` What I can see here:\n${seen.map((x) => `• ${x}`).join('\n')}` : ''}`)
}

export async function screenFlow(text: string, page: PageContext): Promise<Reply | null> {
  const t = normal(text)
  if (!t) return null
  if (pending && Date.now() - pending.at < FRESH && /^(?:show me|show it|show me where|point to it|take me there|go there)$/.test(t)) {
    const p = pending
    if (p.path && !(await go(p.path))) return { text: 'I couldn’t open that page.', source: 'local', ok: false }
    closeChat()
    void point(p.asked, p.path ? 2500 : 0)
    return say(p.path ? 'Here you go.' : 'There it is, I’ve highlighted it.')
  }
  if (ABOUT.some((re) => re.test(t))) return about(page)
  const q = whereAsked(t)
  return q ? find(q, page) : null
}

/** For tests. */
export const clearPointing = () => { pending = null }
