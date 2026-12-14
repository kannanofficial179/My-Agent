/**
 * "Turn on auto fetch", "disable sounds", "set the daily goal to 30": settings changed by asking.
 * Only whole, plain sentences match, and only the user's own words reach this (it is not an AI tool). API keys, provider
 * addresses and sharing notes or tasks with an online provider stay on the Settings screen.
 */
import type { Settings } from '@/db/types'
import { useApp } from '@/store/app'

type Flag = { [K in keyof Settings]-?: Settings[K] extends boolean ? K : never }[keyof Settings]
type Target = Flag | 'bobo' | 'shareData'
const FLAGS: [Target, string, string][] = [
  ['agentAutoFetch', 'Auto-fetch songs', 'web ?fetch|auto[ -]?fetch(?: songs?)?(?: from youtube)?|auto(?:nomous|matic)?[ -]?(?:song |youtube )?se?a?rch|auto(?:matic)? song fetch(?:ing)?'],
  ['agentWebSearch', 'Web search', 'web ?search|online search'],
  ['shareData', 'Sharing notes and tasks with the provider', '(?:note|data|task) sharing|shar(?:e|ing) (?:my )?(?:data|notes?|tasks)(?: and tasks)?'],
  ['agentOnlineEnabled', 'Online AI provider', 'online ai(?: provider)?|ai provider|open ?ai'],
  ['agentSpeak', 'Speaking replies aloud', 'speak(?:ing)? replies(?: aloud)?|voice repl(?:y|ies)|spoken replies'],
  ['agentHistory', 'Conversation history', '(?:chat|conversation) history'],
  ['bobo', 'Bobo wake word', 'bobo|wake ?word|hands[ -]?free'],
  ['streamingEnabled', 'Streaming', 'streaming(?: module)?|video streaming'],
  ['watchHistoryOn', 'Watch history', 'watch history'],
  ['continueWatchingOn', 'Continue watching', 'continue watching'],
  ['savePositionOn', 'Saving the video position', 'sav(?:e|ing) (?:video )?position'],
  ['gameSound', 'Game sounds', 'game sounds?'],
  ['alarmSound', 'Alarm sound', 'alarm sounds?'],
  ['sound', 'Sounds', 'sounds?(?: effects?)?|app sounds?'],
  ['animations', 'Animations', 'animations?'],
  ['reducedMotion', 'Reduced motion', 'reduced? motion'],
  ['hints', 'Hints', 'hints?'],
  ['timed', 'Game timers', 'game timers?'],
  ['systemNotifications', 'System notifications', '(?:system )?notifications?'],
  ['reminders', 'Daily goal reminder', '(?:daily )?goal reminders?'],
  ['autoSave', 'Auto-save', 'auto[ -]?save'],
  ['showLegalMoves', 'Legal move dots', 'legal moves?'],
  ['showCoordinates', 'Board coordinates', '(?:board )?coordinates'],
  ['highlightLastMove', 'Last move highlight', '(?:highlight )?last move(?: highlight)?'],
  ['confirmResign', 'Resign confirmation', 'resign confirm(?:ation)?|confirm resign'],
  ['learnPrefs', 'Learning your preferences', 'learn(?:ing)? (?:my )?preferences'],
]

export interface SettingChange { text: string; ok: boolean }

function parseFlag(t: string): { target: Target; label: string; on: boolean } | null {
  for (const [target, label, names] of FLAGS) {
    const n = `(?:the |my )?(?:${names})(?: setting| mode| option| toggle)?`
    const m = new RegExp(`^(?:turn|switch|put) (on|off) ${n}$|^(?:turn|switch|put|set) ${n} (?:to )?(on|off)$|^(enable|disable|activate|deactivate|start|stop) ${n}$|^${n} (on|off|enable|disable)(?: pannu| panu| pannidu)?$|^(allow) ${n}$`).exec(t)
    if (m) { const word = m.slice(1).find(Boolean)!; return { target, label, on: /^(on|enable|activate|start|allow)$/.test(word) } }
  }
  return null
}

export async function settingsCommand(textIn: string): Promise<SettingChange | null> {
  const t = textIn.toLowerCase().replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok )?(?:bobo )?(?:can you |could you |please |pls )*/, '').replace(/ please$/, '')
  const { settings, patchSettings } = useApp.getState()
  const done = (text: string, ok = true) => ({ text, ok })
  const change = async (patch: Partial<Settings>, text: string) => { await patchSettings(patch); return done(text) }

  const f = parseFlag(t)
  if (f) {
    const word = f.on ? 'on' : 'off'
    if (f.target === 'bobo') {
      const { setPrefs } = await import('@/voice/bobo')
      setPrefs({ enabled: f.on })
      return done(`${f.label} is ${word}.`)
    }
    if (f.target === 'shareData') {
      if (f.on) return done('Sharing your notes and tasks with an online provider has to be switched on by you, in Settings → Assistant.', false)
      return change({ agentShareData: false }, `${f.label} is off.`)
    }
    if (f.target === 'systemNotifications' && f.on && (typeof Notification === 'undefined' || Notification.permission !== 'granted')) return done('Your browser has to allow notifications first. Switch it on in Settings → Notifications.', false)
    if (settings[f.target] === f.on) return done(`${f.label} is already ${word}.`)
    return change({ [f.target]: f.on }, `${f.label} is now ${word}.`)
  }

  let m = /^(?:set|change)(?: the| my)? (daily goal|focus (?:time|length|minutes|duration))(?: minutes)? to (\d{1,3})(?: minutes?| mins?)?$/.exec(t)
  if (m) {
    const n = Math.min(240, Math.max(5, Number(m[2])))
    return m[1].startsWith('daily') ? change({ dailyGoalMinutes: n }, `Your daily goal is now ${n} minutes.`) : change({ focusMinutes: n }, `Focus sessions are now ${n} minutes.`)
  }
  m = /^(?:set|change|make)(?: the| my)? (?:game )?difficulty (?:to )?(easy|medium|hard)$/.exec(t)
  if (m) return change({ gameDifficulty: m[1] as Settings['gameDifficulty'] }, `Game difficulty is now ${m[1]}.`)
  m = /^(?:set|change)(?: the| my)? repl(?:y|ies) language to (english|tamil|thanglish|auto)$|^(?:always )?reply (?:to me )?in (english|tamil|thanglish)$/.exec(t)
  if (m) { const v = m[1] ?? m[2]; return change({ replyLang: ({ english: 'en', tamil: 'ta', thanglish: 'thanglish', auto: 'auto' } as const)[v as 'english'] }, `I’ll reply in ${v === 'auto' ? 'whatever language you use' : v}.`) }
  m = /^(?:set|change|make)(?: the| my)? (?:reply style|replies) (?:to )?(brief|short|friendly)$/.exec(t)
  if (m) { const v = m[1] === 'friendly' ? 'friendly' : 'brief'; return change({ replyStyle: v }, `Replies are now ${v}.`) }
  return null
}
