/**
 * Unfinished requests and follow-ups, for every capability.
 *
 * Any action that fails is kept (in IndexedDB, with the rest of the conversation context) until it succeeds, is cancelled,
 * is replaced, or expires. "Try again" re-reads the original words against what is connected *now*, so connecting a plugin
 * is enough: nothing has to be told about the connection, it is read from the plugin itself.
 */
import { pluginById } from '@/plugins/center/catalog'
import { status } from '@/plugins/center/manager'
import { usePlayer } from '@/music/player'
import { usePA } from '@/pa/store'
import { loadContext, patchContext, type Pending } from './context'
import type { Reply } from './dialogue'
import { redact } from './mailText'
import { go } from './nav'
import { parseTimeAnswer } from './nlp/dates'
import { route } from './pluginFlow'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
const KEEP_MS = 24 * 3600_000
const say = (text: string, ok = true, extra: Partial<Reply> = {}): Reply => ({ text, ok, source: 'local', ...extra })

/** The plugin an action depends on, if any. */
export function capabilityOf(action: string, params: unknown): string | undefined {
  if (action === 'checkGmail' || action === 'checkGoogleCalendar') return 'google'
  if (action === 'checkNewMail' || action === 'readMailFrom' || action === 'searchMail') return 'zoho'
  if (action === 'getWeather') return 'weather'
  if (action === 'convertCurrency') return 'currency'
  if (action === 'readPlugin' || action === 'writePlugin') return (params as { plugin?: string }).plugin
  return undefined
}
const usable = (id: string) => ['connected', 'ready'].includes(status(id))
const NAME: Record<string, string> = { google: 'Google (Gmail)', zoho: 'Zoho Mail' }
const nameOf = (id: string) => NAME[id] ?? pluginById(id)?.name ?? id
const PROBLEM = { off: 'is switched off', setup: 'isn’t connected yet', error: 'needs you to sign in again', planned: 'isn’t available yet', connected: 'is connected', ready: 'is ready' }

export async function pendingRequest(): Promise<Pending | undefined> {
  const p = (await loadContext()).pending
  if (p && Date.now() - p.at > KEEP_MS) { await patchContext({ pending: undefined }); return undefined }
  return p
}
export const cancelPending = () => patchContext({ pending: undefined })

/** Called for every action the assistant runs, so recovery works the same for all of them. */
export async function recordOutcome(action: string, params: unknown, request: string, reply: Reply) {
  const capability = capabilityOf(action, params)
  const pending = await pendingRequest()
  if (reply.ok) {
    const done = { action, request: redact(request).slice(0, 300), at: Date.now(), link: reply.cards?.find((c) => c.link?.startsWith('/'))?.link }
    const finishes = pending && (pending.action === action || (!!capability && !!pending.capability))
    await patchContext({ lastDone: done, ...(finishes ? { pending: undefined } : {}) })
    return
  }
  // A request waiting for a plugin is not forgotten because something unrelated failed in between.
  if (pending?.capability && !capability) return
  await patchContext({ pending: { request: redact(request).slice(0, 300), action, params, capability, error: reply.text.slice(0, 300), at: Date.now() } })
}

const RETRY = /^(?:please )?(?:try (?:it |that )?(?:again|now)|retry(?: it| that)?|do (?:it|that)(?: now| again)?|run (?:it|that)(?: again)?|check (?:it |again )?(?:now|again)|go ahead|use the (?:plugin|one) i (?:just )?connected|marubadi (?:paaru|try pannu|pannu)|ippo (?:pannu|paaru|try pannu))$/
const CONNECTED = /^(?:done|(?:i )?(?:have |ve )?(?:re)?connected(?: it| now| \w+)?|(?:\w+ |it is |it's )?(?:is )?(?:re)?connected(?: now)?|(?:re)?connect panniten)$/
const CONTINUE = /^(?:please )?(?:continue|resume|keep going|carry on)(?: that| it)?$/

async function retry(p: Pending, source: 'chat' | 'voice', exec: Exec): Promise<Reply> {
  // "check my mail" asked before anything was connected must now go to whichever mailbox is connected.
  const again = p.capability ? route(p.request) : null
  const action = again?.action ?? p.action; const params = again?.params ?? p.params
  const capability = capabilityOf(action, params)
  if (capability && !usable(capability)) {
    return say(`I still have your request “${p.request}”. ${nameOf(capability)} ${PROBLEM[status(capability)]}: open Settings → Plugins, then say “try again”.`, false, { chips: ['Open plugins', 'Cancel that'] })
  }
  return exec(action, params, { source })           // high-risk actions ask for confirmation again here
}

export async function followUp(textIn: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const t = textIn.toLowerCase().replace(/[!?.,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok )?bobo /, '')
  const ctx = await loadContext(); const pending = await pendingRequest()

  if (pending && /^(?:cancel|forget|drop|leave) (?:that|it|the (?:pending )?(?:request|task))$/.test(t)) { await cancelPending(); return say(`Cancelled: “${pending.request}”.`) }

  if (RETRY.test(t)) {
    if (pending) return retry(pending, source, exec)
    if (ctx.lastDone) return say(`“${ctx.lastDone.request}” already finished, so I haven’t run it again. Ask for it again if you want it repeated.`)
    return say('Nothing is waiting to be retried. Tell me what you’d like me to do.')
  }
  if (pending?.capability && CONNECTED.test(t)) return retry(pending, source, exec)
  if (pending && CONTINUE.test(t)) {
    const p = usePlayer.getState()
    if (p.queue.length && p.status === 'paused') return say(`Do you mean your request “${pending.request}” or the paused music? Say “try again” or “resume music”.`, true, { chips: ['Try again', 'Resume music'] })
    return retry(pending, source, exec)
  }

  if (/^(?:open|show)(?: me)?(?: it| that)?$/.test(t) && t !== 'open' && t !== 'show') {
    const link = pending?.capability ? `/settings?s=plugins&p=${pending.capability}` : ctx.lastDone?.link
    if (link) return (await go(link)) ? say('Opened it.') : say('I couldn’t open that screen.', false)
  }
  if (ctx.lastReply && /^(?:add|save|put) (?:this|that|it) (?:to|in|into) (?:my )?notes?$/.test(t)) {
    return exec('createNote', { title: ctx.lastReply.split('\n')[0].slice(0, 80), body: ctx.lastReply }, { source })
  }
  // "make it 7 PM" straight after a reminder
  const move = /^(?:make|change|move) (?:it|that) (?:to |at )?(.+)$|^(?:make it|at) (\d.*)$/.exec(t)
  if (move && ctx.lastReminder && !ctx.lastSchedule) {
    const when = parseTimeAnswer(move[1] ?? move[2], new Date())
    const old = usePA.getState().reminders.find((r) => r.id === ctx.lastReminder!.id && !r.done)
    if (old && when.time) {
      const [h, m] = when.time.split(':').map(Number); const at = new Date(old.at); at.setHours(h, m, 0, 0)
      if (at.getTime() <= Date.now()) return say('That time has already passed, so I left the reminder as it was.', false)
      const r = await exec('createReminder', { title: old.title, at: at.getTime(), repeat: old.repeat }, { source })
      if (r.ok) await usePA.getState().deleteReminder(old.id)
      return r
    }
  }
  return null
}
