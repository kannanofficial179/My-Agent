/**
 * What Chromium Control may touch. This is enforced by the executor (engine.ts / driver.ts) on every step and
 * every click — the settings UI only shows it. Nothing outside Hobbay's own routes and DOM is ever reachable.
 */
export type ModuleId = 'notes' | 'tasks' | 'budgets' | 'reminders' | 'focus' | 'music' | 'games' | 'chess' | 'streaming' | 'settings' | 'calendar'

export const MODULES: { id: ModuleId; label: string; hint: string }[] = [
  { id: 'notes', label: 'Notes', hint: 'Create and open notes' },
  { id: 'tasks', label: 'Tasks', hint: 'Add and complete tasks' },
  { id: 'budgets', label: 'Budgets', hint: 'Create budgets' },
  { id: 'reminders', label: 'Reminders', hint: 'Add reminders' },
  { id: 'focus', label: 'Focus timer', hint: 'Start a focus session' },
  { id: 'calendar', label: 'Calendar', hint: 'Open the calendar' },
  { id: 'music', label: 'Music', hint: 'Open the music library' },
  { id: 'games', label: 'Games', hint: 'Open games' },
  { id: 'chess', label: 'Chess player', hint: 'Let Bobo play chess in the real board' },
  { id: 'streaming', label: 'Streaming', hint: 'Open Streaming' },
  { id: 'settings', label: 'Settings', hint: 'Open Settings pages' },
]
export const ALL_MODULES = MODULES.map((m) => m.id)

/** Hobbay's own routes, and the module that has to be switched on to visit each. Anything else is refused. */
const ROUTES: [RegExp, ModuleId | null][] = [
  [/^\/$/, null], [/^\/notes$/, 'notes'], [/^\/tasks$/, 'tasks'], [/^\/calendar$/, 'calendar'], [/^\/progress$/, null],
  [/^\/music$/, 'music'], [/^\/streaming$/, 'streaming'], [/^\/settings$/, 'settings'],
  [/^\/(hub|training|games|puzzles|openings|learn|coach|brain|versus|leaderboard)$/, 'games'], [/^\/g\/[\w-]+$/, 'games'],
  [/^\/play$/, 'chess'], [/^\/analysis\/[\w-]+$/, 'chess'],
]

export type Verdict = { ok: true; path: string; module: ModuleId | null } | { ok: false; reason: string }

/** A route inside Hobbay ("/notes?tab=budget"). Rejects URLs, other origins, protocol-relative and traversal paths. */
export function checkPath(input: string, enabled: readonly ModuleId[] = ALL_MODULES): Verdict {
  const raw = String(input ?? '').trim()
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return { ok: false, reason: 'Only pages inside Hobbay can be opened.' }
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.includes('\\') || /\.\.|%2e%2e|%2f%2f|[\u0000-\u001f]/i.test(raw)) return { ok: false, reason: 'That address is not a Hobbay page.' }
  const [path] = raw.split(/[?#]/)
  const hit = ROUTES.find(([re]) => re.test(path))
  if (!hit) return { ok: false, reason: `${path} is not a page Chromium Control may use.` }
  if (hit[1] && !enabled.includes(hit[1])) return { ok: false, reason: `The ${MODULES.find((m) => m.id === hit[1])?.label ?? hit[1]} module is not allowed in Chromium Control settings.` }
  return { ok: true, path: raw, module: hit[1] }
}

/** Is this element inside Hobbay's own app (not the control panel, not a foreign frame) and safe to operate? */
export function checkElement(el: Element | null, root: ParentNode = document): { ok: true } | { ok: false; reason: string } {
  if (!el || !el.isConnected) return { ok: false, reason: 'The control is no longer on the page.' }
  if (el.ownerDocument !== document) return { ok: false, reason: 'That control is in another document.' }
  if (el.closest('[data-control-ui]')) return { ok: false, reason: 'Chromium Control does not operate its own controls.' }
  if (el.closest('iframe,object,embed')) return { ok: false, reason: 'Embedded external content is off limits.' }
  const a = el.closest('a[href]') as HTMLAnchorElement | null
  if (a) {
    const href = a.getAttribute('href') ?? ''
    const external = !(href.startsWith('#') || href.startsWith('/') && !href.startsWith('//')) || a.target === '_blank'
    if (external) return { ok: false, reason: 'External links are blocked.' }
  }
  const form = el.closest('form[action]') as HTMLFormElement | null
  if (form && /^[a-z]+:\/\//i.test(form.getAttribute('action') ?? '') && !form.action.startsWith(location.origin)) return { ok: false, reason: 'External forms are blocked.' }
  if (root !== document && !(root as Node).contains(el)) return { ok: false, reason: 'Outside the controlled area.' }
  return { ok: true }
}

/** Phrases that ask for things Chromium Control must never do, whatever the settings say. */
const FORBIDDEN = /\b(gmail|google drive|drive\.google|youtube\.com|facebook|instagram|twitter|whatsapp web|another tab|other tabs?|my desktop|file ?system|terminal|powershell|cmd\.exe|bash|shell command|run (?:a )?(?:command|script)|https?:\/\/|www\.)\S*/i
export function forbiddenRequest(text: string): string | null {
  const m = FORBIDDEN.exec(text)
  return m ? `Chromium Control only operates Hobbay itself. I can't use “${m[0].trim()}” — no outside websites, tabs, apps, files or commands.` : null
}
