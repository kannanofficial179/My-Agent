/** Bobo ⇄ the browser: decides whether a message is about it, brings it on screen, and says honestly what happened. */
import { currentPath, go } from '@/agent/nav'
import { turnSignal } from '@/agent/activity'
import { llmEnabled } from '@/agent/llm'
import { isRunning, newPlan, runPlan } from '@/control/engine'
import { lockedOf } from '@/privacy/store'
import { assistantMayUse } from '@/studio/store'
import { disableBobo, emergencyStop, loadSafety, mayAct, pauseAnalysis, resumeBobo, useSafety } from '../safety'
import { activeTab, entryOf, loadBrowser, openOutside, useBrowser } from '../store'
import { parseBrowser, type Step } from './intent'
import { canLive, connect, turnOn } from '../live/client'
import { isOver, loadTasks, note, unfinished, useTasks } from '../live/tasks'
import { provider } from '../provider'
import { look } from '../live/provider'
import { hostOf } from '../url'
import type { TaskRow } from '../types'
import type { FilmAsk } from '@/films/ask'
import { lastReport } from './skill'

export interface BrowserReply { text: string; ok: boolean; chips?: string[] }
const FRESH = 30 * 60_000
let usedAt = 0, extra = ''
export const resetBrowserMemory = () => { usedAt = 0; extra = '' }
const LOCKED = 'The browser is locked. Unlock it first.'
const NOCHROME = 'I can’t control Chrome itself, so I used Hobbay’s own browser.'

export async function runBrowser(goal: string, o: { steps?: Step[]; done?: string[]; extra?: string; resume?: TaskRow; film?: FilmAsk } = {}): Promise<BrowserReply> {
  if (isRunning()) return { text: 'I am in the middle of something. Say “stop” to cancel it, or wait for it to finish.', ok: false, chips: ['Stop'] }
  await loadSafety(); const no = mayAct(); if (no) return { text: no, ok: false }
  await loadBrowser(); if (currentPath() !== '/browser') await go('/browser')
  // the details for a form are the person's own: they stay out of the run history
  if (o.steps?.some((s) => s.do === 'form')) goal = 'Prepare the form'
  const r = await runPlan(newPlan(goal.slice(0, 140), [{ kind: 'browser.task', params: { goal, ...o } }])), rep = lastReport(); usedAt = Date.now()
  if (r.plan.outcome === 'stopped') return { text: mayAct() ?? 'Stopped. Your pages are as they were.', ok: true }
  if (!rep) return { text: r.plan.error ?? r.summary, ok: false }
  if (rep.question) return { text: rep.text.includes(rep.question) || o.steps ? rep.text : `${rep.text}\n${rep.question}`, ok: true }
  return { text: rep.text, ok: rep.status === 'complete', chips: rep.chips ?? (rep.status === 'complete' || o.steps ? undefined : ['Continue', 'Cancel browser task']) }
}

/** What was done just now, for “open the third one”, “something cheaper” or “do the same for Friday”. */
function before(): string {
  const t = useTasks.getState().task; if (!t || Date.now() - t.updated > FRESH) return ''
  return [`They asked: ${t.goal}`, t.items.length ? `Results shown to them:\n${t.items.map((x, i) => `${i + 1}. ${x.title} <${x.url}> ${Object.entries(x.facts).map(([k, v]) => `${k}: ${v}`).join(', ')}`).join('\n')}` : '', t.answer ? `You answered: ${t.answer.slice(0, 900)}` : ''].filter(Boolean).join('\n')
}
const FOLLOW = /\b(?:cheaper|cheapest|better|another|others?|instead|these|those|them|third|second|first|last one|same|again|more (?:results|options|like)|change (?:that|it|the)|sort|filter|under|below|above|within|closer|nearer|compare|kammi|vera|innum|athu|adhu)\b|வேறு|மற்ற|குறைந்த|இவை|அதை/i
const DOING = /^(?:please |can you |could you |bobo,? )*(?:find|get|check|look|show|order|compare|open|go|visit|fill|search|track|download|apply|reserve|book|buy|pick|choose|sort|filter|add|remove|change|use|select|try|log|sign|send|submit|write|post|watch|collect|extract|list|gather|research|see|browse|fetch|read|tell|which|what|where|who|how|is|are|does|kandupidi|thedu|paaru|paar|kaattu|kaami|venum|vendum)\b|தேடு|கண்டுபிடி|காட்டு|பார்|வேண்டும்/i
const MINE = /\b(?:my (?:notes?|tasks?|reminders?|songs?|music|playlists?|budgets?|expenses?|calendar|alarms?|habits?)|remind me|alarm|play|note|weather|time is it|joke|settings|chess|sudoku)\b|^(?:please |can you |could you )*(?:write|compose|make up|tell)(?: me)? (?:an? |the |some )?(?:\w+ )?(?:poem|story|essay|song|lyrics|haiku|riddle|speech)\b/i

const URLS = /\bhttps?:\/\/[^\s"'<>]+/gi
/** “<address> log in it”, “sign in to this site”. The person signs in on the page itself; Bobo opens it and says what is there. */
const SIGNIN = /^(?:(?:please|can you|could you|and|then|now|just|open|go|to|it|this|that|check|one|the|link|site|page|use|in|i want to|bobo)[\s,.:]+)*(?:log|sign)[ -]?(?:me[ -])?in(?:to)?\b(?![.\w-]*\.[a-z]{2,})(?!\s+(?:page|screen|error|problem|with google to hobbay))|^(?:login)\b(?=\s*(?:$|it|here|to|this|pannu|for me))/i
async function signIn(text: string, onPage: boolean): Promise<BrowserReply | null> {
  const url = text.match(URLS)?.[0], rest = text.replace(URLS, ' ').replace(/\s+/g, ' ').trim(), given = /\bpass(?:word|code|wd)?\b\s*[:=]/i.test(rest); if (!SIGNIN.test(rest) && !(url && given) || /\bhobbay\b/i.test(rest)) return null
  if (!url && !(onPage && entryOf(activeTab()).kind === 'page')) return null
  if (canLive() && !await connect()) await turnOn(); if (url) { const r = await runBrowser(`Open ${hostOf(url)}`, { steps: [{ do: 'open', url, name: hostOf(url) }] }); if (!r.ok) return r }
  const e = entryOf(activeTab()); if (e.kind !== 'page') return null
  const host = hostOf(e.url), kept = given ? ' I did not use the password you wrote, and it is hidden in this chat.' : ''
  if (!provider().live) return { text: `${canLive() ? `Signing in needs the live browser, because ${host} has to run as a real page. Turn it on with the screen button at the top of Browser, then ask me again.` : `Signing in to ${host} needs the live browser, which runs on a computer. On a phone, open the site in your system browser.`}${kept}`, ok: false }
  const p = await look(activeTab()!.id, turnSignal())
  if (p.wall === 'captcha') return { text: `${host} asks to check that you are a person. Only you can answer that, on the page. Then sign in there.${kept}`, ok: true }
  if (p.wall === 'login') return { text: `The sign-in page of ${host} is open. Click its boxes and type your ID and password there yourself, then press the sign-in button. I never type or keep passwords.${kept} The live browser remembers that you are signed in, so tell me what to do next once you are in.`, ok: true, chips: ['Summarize this page'] }
  const enter = p.elements.find((x) => /^(?:log ?in|sign ?in)\b/i.test(x.name)); return { text: enter ? `“${p.title}” is open and has “${enter.name}”. Say “click ${enter.name}” and I will open the sign-in page.${kept}` : `“${p.title}” is open and does not ask you to sign in, so you may already be signed in. Tell me what to do there.${kept}`, ok: true, chips: enter ? [`Click ${enter.name}`] : ['Summarize this page'] }
}

export async function browserFlow(text: string): Promise<BrowserReply | null> {
  const onPage = currentPath() === '/browser', st = useSafety.getState(), locked = lockedOf(['browser']).length > 0, last = st.last && Date.now() - st.last.at < FRESH ? st.last : null
  if (onPage) await loadTasks()
  if (!locked && !isRunning()) { const g = assistantMayUse('research'), s = g.ok && !mayAct() ? await signIn(text, onPage) : null; if (s) return s }
  const cut = !last && (onPage || /\b(?:browser|website|where you stopped|last task|that task)\b/i.test(text)) ? unfinished() : null, live = onPage && !!provider().live
  let p = parseBrowser(text.replace(/^(continue|resume|carry on|go on) (?:from )?(?:where (?:you|we) (?:stopped|left off)|(?:the |that |my )?(?:last |browser )*task)\b.*$/i, '$1'), { browsing: onPage || Date.now() - usedAt < FRESH, paused: !!last || !!cut, here: onPage && entryOf(activeTab()).kind === 'page' })
  // in the live browser, a request is a task for it unless it is plainly about something else
  if (live && llmEnabled() && !last?.question && !MINE.test(text)) { const recent = before(); if (!p && (DOING.test(text.trim()) || recent && FOLLOW.test(text)) || p?.kind === 'steps' && recent && FOLLOW.test(text) && p.steps.length === 1 && ['ask', 'goto', 'find', 'compare'].includes(p.steps[0].do)) p = { kind: 'task', goal: text.trim(), explicit: true, chrome: false } }
  if (!p && !last?.question) return null
  await loadSafety()
  const ok = (t: string, chips?: string[]): BrowserReply => ({ text: t, ok: true, chips })
  if (locked && p && ['start', 'show', 'outside'].includes(p.kind)) { await go('/browser'); return { text: LOCKED, ok: false } }
  switch (p?.kind) {
    case 'emergency': if (!onPage && !isRunning()) return null; emergencyStop(); return ok('Bobo is stopped. Your pages stay open. Say “resume Bobo” when you want me to use the browser again.', ['Resume Bobo'])
    case 'disable': disableBobo(); return ok('Done. I can no longer use the browser. It still works for you, and you can turn me back on in Settings → Browser.')
    case 'enable': case 'resume': if (p.kind === 'resume' && useSafety.getState().bobo === 'disabled') return { text: mayAct()!, ok: false }; if (p.kind === 'enable' || useSafety.getState().bobo === 'stopped') { resumeBobo(); return ok('I can use the browser again.') } return p.kind === 'resume' && isRunning() ? null : ok('I can already use the browser.')
    case 'pauseAnalysis': pauseAnalysis(true); return ok('Page analysis is paused. I can still open pages, but I won’t read them.', ['Resume analysis'])
    case 'resumeAnalysis': pauseAnalysis(false); return ok('Page analysis is on again. I only read a page when you ask.')
    case 'drop': extra = ''; { const t = useTasks.getState().task; if (t && !isOver(t)) note({ state: 'CANCELLED' }) } useSafety.setState({ last: null }); return ok('Okay, I dropped that browser task.')
    case 'start': await loadBrowser(); await go('/browser'); return ok('The browser is open. Tell me a site or something to search for.')
    case 'show': await loadBrowser(); await go(`/browser?show=${p.panel}`); return ok(p.panel === 'reading' ? 'Here is your reading list.' : `Here ${p.panel === 'history' ? 'is your browsing history' : 'are your bookmarks'}.`)
    case 'outside': {
      await loadBrowser(); const e = entryOf(activeTab()); if (e.kind !== 'page') return { text: 'No page is open in Hobbay’s browser.', ok: false }
      const no = mayAct(); if (no) return { text: no, ok: false }
      return openOutside(e.url) ? ok('Opened in your system browser. You have left Hobbay’s browser for that page, so I can’t see it or help with it there.') : { text: 'Your browser blocked the new window. Use the “Open in system browser” button on the page instead.', ok: false }
    }
  }
  const may = () => { if (locked) return { text: LOCKED, ok: false }; const g = assistantMayUse('research'); return g.ok ? null : { text: `${g.who} isn’t allowed to use ${g.need}. Switch to Bobo first.`, ok: false } }
  if (cut && p?.kind === 'continue') return may() ?? runBrowser(cut.goal, { resume: cut, extra: before() })
  if (last && (p?.kind === 'continue' || last.question && !p)) { if (last.question && p?.kind !== 'continue') extra = `${extra ? `${extra}; ` : ''}${last.question} → ${text.trim().slice(0, 400)}`; return may() ?? runBrowser(last.goal, { done: last.done, extra, resume: unfinished() ?? undefined }) }
  if (!p || p.kind !== 'steps' && p.kind !== 'task') return null
  extra = ''; const near = onPage || Date.now() - usedAt < FRESH
  if (p.kind === 'task' && live && !llmEnabled()) return { text: 'I can’t work out a whole task by myself without an AI provider. You can add one in Settings → Assistant. Without it, name one step at a time, such as “open wikipedia.org”, “type "tea" in the search box”, “press enter”, “open the second result” or “summarize this page”.', ok: false }
  if (p.kind === 'task') { if (!p.explicit && !onPage || !llmEnabled()) return null; { await connect(); return may() ?? runBrowser(text.trim(), provider().live ? { extra: before() } : {}) } }       // without a provider, Bobo's other skills get it
  const first = p.steps[0].do, about = onPage || near && useBrowser.getState().tabs.length > 0
  // away from the browser, a plain "search for…" belongs to Bobo's web research, which asks for consent first
  if (!p.explicit && !(about && first !== 'search') && !onPage) return null
  const r: BrowserReply = may() ?? await runBrowser(text.trim(), { steps: p.steps }); return p.chrome && !provider().live && r.ok && /\bchrome\b|குரோம்/i.test(text) ? { ...r, text: `${NOCHROME}\n${r.text}`, chips: r.chips ?? ['Open in system browser'] } : r
}
