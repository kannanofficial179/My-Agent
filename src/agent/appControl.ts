/**
 * App control: "take me there", "go back", theme, plugin and "where am I" requests, in English and Thanglish.
 * One table of screens is the source of truth. A request only matches when what is left after the command words IS a known screen or
 * plugin, so "show my github commits" or "open my project note" are left to the rules that handle them.
 */
import { PLUGINS, pluginById } from '@/plugins/center/catalog'
import { status } from '@/plugins/center/manager'
import { useApp } from '@/store/app'
import { currentLocation, go } from './nav'

export interface Screen { path: string; label: string; names: string[] }
const s = (path: string, label: string, ...names: string[]): Screen => ({ path, label, names: [label.toLowerCase(), ...names] })
export const SCREENS: Screen[] = [
  s('/', 'Home', 'dashboard', 'main screen', 'home screen'),
  s('/settings', 'Settings', 'setting', 'preferences', 'app settings'),
  s('/settings?s=plugins', 'Plugins', 'plugin', 'plugin settings', 'plugins settings', 'integrations', 'integration settings'),
  s('/settings?s=appearance', 'Personalize', 'personalize settings', 'appearance settings', 'theme settings', 'display settings', 'colour settings', 'color settings'),
  s('/settings?s=notifications', 'Notification settings', 'notifications', 'notification'),
  s('/settings?s=play', 'Sound & chess settings', 'sound settings', 'chess settings'),
  s('/settings?s=account', 'Account settings', 'account'),
  s('/settings?s=assistant', 'Assistant settings', 'bot settings', 'voice settings', 'chatbot settings'),
  s('/settings?s=games', 'Game settings', 'games settings'),
  s('/settings?s=memory', 'Memory', 'memory settings', 'bot memory', 'memories'),
  s('/settings?s=data', 'Your data', 'data', 'data settings', 'backup', 'restore', 'backup settings', 'diagnostics'),
  s('/settings?s=about', 'About', 'updates', 'about app', 'version'),
  s('/music', 'Music', 'music player', 'music library', 'songs', 'my songs', 'player'),
  s('/music?tab=playlists', 'Playlists', 'playlist', 'music playlists'),
  s('/music?tab=favourites', 'Favourite songs', 'favourites', 'favorites', 'favorite songs', 'liked songs'),
  s('/music?tab=search', 'Music search', 'song search', 'search music'),
  s('/nutrition', 'Nutrition', 'nutrition and wellness', 'food diary', 'food tracker', 'diet tracker', 'wellness'),
  s('/drive', 'Driving Mode', 'driving dashboard', 'dashboard for driving'),
  s('/cloud', 'Cloud', 'cloud storage', 'hobbay cloud', 'cloud library'),
  s('/tasks', 'Tasks', 'task', 'task list', 'todo', 'todos', 'to do', 'to do list'),
  s('/tasks?f=done', 'Completed tasks', 'done tasks', 'finished tasks'),
  s('/tasks?f=today', "Today's tasks", 'today tasks', 'overdue tasks'),
  s('/tasks?f=upcoming', 'Upcoming tasks'),
  s('/notes', 'Notes', 'note'),
  s('/calendar', 'Calendar', 'agenda', 'schedule'),
  s('/progress', 'Progress', 'statistics', 'stats', 'analytics', 'weekly progress', 'week progress'),
  s('/profile', 'Profile', 'user profile'),
  s('/hub', 'Games', 'game hub', 'games hub', 'all games'),
  s('/games', 'Chess history', 'game history', 'past games'),
  s('/puzzles', 'Puzzles', 'puzzle'),
  s('/openings', 'Openings'),
  s('/learn', 'Lessons', 'lesson', 'learn'),
  s('/coach', 'AI Coach', 'coach'),
  s('/leaderboard', 'Leaderboard'),
  s('/achievements', 'Achievements'),
  s('/brain', 'Brain training', 'brain'),
  s('/workflows', 'Workflows', 'workflow', 'automations', 'automation', 'routines'),
]

const PLUGIN_NAMES: [string, string[]][] = PLUGINS.map((p) => {
  const extra: Record<string, string[]> = { google: ['gmail', 'google', 'google calendar'], zoho: ['zoho', 'zoho mail'], telegram: ['telegram'], maps: ['maps', 'google maps'], stackoverflow: ['stackoverflow', 'stack overflow'] }
  return [p.id, [p.name.toLowerCase(), ...(extra[p.id] ?? [])]]
})
const pluginIn = (x: string) => PLUGIN_NAMES.find(([, names]) => names.includes(x))?.[0]

export type AppCommand =
  | { kind: 'nav'; screen: Screen } | { kind: 'back' } | { kind: 'where' } | { kind: 'theme'; theme: 'light' | 'dark' } | { kind: 'themeQuery' }
  | { kind: 'plugin'; id: string | null; want: 'status' | 'connect' | 'open' | 'howto' } | { kind: 'aboutPlugins' } | { kind: 'video' } | { kind: 'sizes' } | { kind: 'pause' } | { kind: 'reminders' } | { kind: 'history' }

/** Within one typo for short words, two for long ones. */
function close(a: string, b: string): boolean {
  const max = a.length >= 9 ? 2 : a.length >= 5 ? 1 : 0
  if (Math.abs(a.length - b.length) > max) return false
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) { const row = [i]; for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = row }
  return prev[b.length] <= max
}
function screenFor(x: string): Screen | undefined {
  return SCREENS.find((sc) => sc.names.includes(x)) ?? SCREENS.find((sc) => sc.names.some((n) => n.length >= 5 && close(x, n)))
}

const VERB_FIRST = /^(?:open|opn|show|go to|goto|go|take me to|take me|bring me to|navigate to|switch to|view|see|display|where is|where are|where's|wheres|where can i (?:find|see))\s+/
const VERB_LAST = /\s+(?:open pannu|open panu|open|kaatu|kaattu|kaami|kaamikka|kaattunga|ku po|ku ponga|po|enga irukku|enga iruku|enga|paakanum|paaka venum)$/
const FILLER = /\b(?:me|my|the|a|an|en|ennoda|page|screen|tab|section|menu|please|pls|plz|now|app|all)\b/g
const tidy = (x: string) => x.replace(FILLER, ' ').replace(/\s+/g, ' ').trim()

export function parseApp(textIn: string): AppCommand | null {
  const t = textIn.toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok |okay |hi )?(?:can you |could you |please |pls |plz |i want to |i wanna )+/, '')
  if (!t) return null
  if (/^(go back|back|previous screen|previous page|go to (the )?previous (screen|page)|pinnadi po|pinnaadi po|thirumbi po)$/.test(t)) return { kind: 'back' }
  if (/^(what|which) (screen|page) (am i on|is this)$|^where am i$/.test(t)) return { kind: 'where' }
  if (/^(what|which) (theme|mode) (is (it|this|on|set)|am i (on|using))$/.test(t)) return { kind: 'themeQuery' }
  { const m = /^(?:make|set|keep|use|change)(?: the| my)? (light|dark|white|black|bright|night)(?: screen| theme| mode| ui| background)?(?: (?:as )?(?:the |my )?default(?: theme| mode)?)?$|^(?:make|set) (?:my |the )?default (?:theme|mode|screen)(?: to| as)? (light|dark)$/.exec(t)
    const w = m?.[1] ?? m?.[2]; if (w) return { kind: 'theme', theme: /light|white|bright/.test(w) ? 'light' : 'dark' } }
  if (/\b(button|font|text|icon)s?\b.*\b(small|smaller|big|bigger|large|larger|size)\b|\b(small|smaller|big|bigger|larger) (button|font|text|icon)s?\b/.test(t)) return { kind: 'sizes' }
  if (/\bmovies?\b|\bvideo (player|settings|library)\b|\bmy videos\b|\bvlc\b|\bpadam (podu|play)\b/.test(t) && !/\b(remind|note|task|event|every|songs?|music|paatu|bgm)\b/.test(t)) return { kind: 'video' }
  if (/^(paattu|paatu|pattu|song|music) (nirutt?hu|niruthu|nirutthunga|stop pannu|pause pannu)$/.test(t)) return { kind: 'pause' }

  if (/^(?:(?:show|list|see|view|check|open)(?: me)?(?: all)?(?: my)?(?: upcoming)? reminders?|(?:my )?(?:upcoming )?reminders?(?: list)? (?:kaatu|kaattu|kaami))$/.test(t)) return { kind: 'reminders' }
  if (/^(?:show|open|see|view)(?: me)?(?: my)? (?:music|song|listening) history$/.test(t)) return { kind: 'history' }

  // plugins: status, connect, how-to
  if (/^what (are|is) (a )?plugins?$/.test(t)) return { kind: 'aboutPlugins' }
  { const m = /^(?:check )?(?:whether |if )?(?:is )?(?:my )?(.+?) (?:is )?connected(?: or not)?$|^(.+?) connect aa?(?:gi)? irukk?a$|^check (?:my )?(.+?) (?:connection|status|plugin)$|^check (gmail)$/.exec(t)
    const name = m && tidy(m[1] ?? m[2] ?? m[3] ?? m[4]); const id = name ? pluginIn(name) : undefined; if (id) return { kind: 'plugin', id, want: 'status' } }
  { const m = /^(how (?:do|can) i )?(?:connect|setup|set up|link|configure)(?: to)? (.+)$|^(.+?) connect (?:pannu|panu)$/.exec(t)
    if (m) { const name = tidy(m[2] ?? m[3]).replace(/ (plugin|account)$/, ''); if (/^(this|that)( one)?$|^it$|^indha$/.test(name) || /^this one$/.test((m[2] ?? '').trim())) return { kind: 'plugin', id: null, want: 'connect' }; const id = pluginIn(name); if (id) return { kind: 'plugin', id, want: m[1] ? 'howto' : 'connect' } } }

  // navigation
  const first = t.replace(VERB_FIRST, ''); const last = first.replace(VERB_LAST, '')
  const asked = last !== t || /^now /.test(t)
  if (!asked) return null
  const target = tidy(last)
  const plug = pluginIn(target.replace(/ (plugin|settings|integration)$/, ''))
  if (plug && / (plugin|integration)$/.test(target)) return { kind: 'plugin', id: plug, want: 'open' }
  const screen = screenFor(target)
  return screen ? { kind: 'nav', screen } : null
}

export type Exec = (action: string, params: unknown, opts?: { source?: 'chat' | 'voice' }) => Promise<AppReply>
export interface AppReply { text: string; ok?: boolean; source: string }
const reply = (text: string, ok = true) => ({ text, ok, source: 'app' as const })
const STATUS_TEXT = { connected: 'is connected', ready: 'is ready to use (no sign-in needed)', off: 'is switched off', setup: 'is not connected yet', error: 'needs attention: its sign-in no longer works', planned: 'isn’t built yet, so it can’t be connected' }
const labelHere = () => { const at = currentLocation(); return (SCREENS.find((x) => x.path === at) ?? SCREENS.find((x) => x.path === at.split('?')[0]))?.label ?? at }
const open = async (path: string, label: string, then = '') => ((await go(path)) ? reply(`Opened ${label}.${then ? ` ${then}` : ''}`) : reply(`I couldn’t open ${label}.`, false))

export async function runApp<R extends AppReply>(c: AppCommand, source: 'chat' | 'voice', exec: (action: string, params: unknown, opts: { source: 'chat' | 'voice' }) => Promise<R>): Promise<R> {
  const out = async (r: Promise<AppReply> | AppReply) => (await r) as R
  switch (c.kind) {
    case 'nav': {
      const path = c.screen.path
      // screens that have content worth reading out: show it and open it
      const read: Record<string, [string, unknown]> = { '/tasks': ['searchTasks', { filter: 'pending' }], '/tasks?f=done': ['searchTasks', { filter: 'done' }], '/progress': ['getWeeklyProgress', {}] }
      const there = await go(path)
      if (!there) return out(reply(`I couldn’t open ${c.screen.label}.`, false))
      if (!read[path]) return out(reply(`Opened ${c.screen.label}.`))
      const r = await exec(read[path][0], read[path][1], { source })
      return { ...r, text: `Opened ${c.screen.label}. ${r.text}` }
    }
    case 'back': {
      const before = window.location.hash
      if (((window.history.state as { idx?: number } | null)?.idx ?? window.history.length - 1) <= 0) return out(before.replace(/^#/, '') in { '': 1, '/': 1 } ? reply('You’re already on Home.', false) : open('/', 'Home'))
      window.history.back()
      for (let i = 0; i < 40 && window.location.hash === before; i++) await new Promise((r) => setTimeout(r, 40))
      return out(window.location.hash === before ? reply('There’s nothing to go back to.', false) : reply(`Went back to ${labelHere()}.`))
    }
    case 'where': return out(reply(`You’re on ${labelHere()}.`))
    case 'themeQuery': return out(reply(`The app is using ${useApp.getState().settings.theme} mode, and that’s what it opens with.`))
    case 'theme': {
      const r = await exec('changeTheme', { theme: c.theme }, { source })
      return r.ok === false ? r : { ...r, text: `Done — ${c.theme === 'light' ? 'Light' : 'Dark'} is now your default theme.` }
    }
    case 'plugin': {
      const id = c.id ?? new URLSearchParams(currentLocation().split('?')[1] ?? '').get('p')
      const p = id ? pluginById(id) : undefined
      if (!p) return out(open('/settings?s=plugins', 'Plugins', 'Tell me which one to connect.'))
      const state = `${p.name} ${STATUS_TEXT[status(p.id)]}.`
      if (c.want === 'status') return out(reply(state, ['connected', 'ready'].includes(status(p.id))))
      const how = p.setup?.length ? ` To connect: ${p.setup.join(' ')}` : p.kind === 'planned' ? '' : ' Follow the steps on this screen; sign-in has to be done by you.'
      return out(open(`/settings?s=plugins&p=${p.id}`, p.name, c.want === 'open' ? state : `${state}${how}`))
    }
    case 'aboutPlugins': return out(reply('Plugins link Hobbay to other services, such as mail, GitHub or Todoist, so I can read or act on them when you ask. Say “open plugins” to see them.'))
    case 'video': return out(reply('Videos are in Streaming (switch it on in Settings → Modules). Say “open streaming”, or paste a video link with “add this video”.', false))
    case 'sizes': return out(open('/settings?s=appearance', 'Appearance', 'There’s no button or text size setting yet, so I haven’t changed anything.').then((r) => ({ ...r, ok: false })))
    case 'pause': return exec('pauseMusic', {}, { source })
    // reminders live on Home; open it and read the saved ones
    case 'reminders': { await go('/'); return exec('listReminders', {}, { source }) }
    case 'history': { await go('/music'); return exec('getListeningHistory', {}, { source }) }
  }
}
