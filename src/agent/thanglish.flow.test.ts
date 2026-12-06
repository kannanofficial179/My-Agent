import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { setNavigator } from './nav'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { startAgent } from './index'
import { engine } from './workflow/engine'
import { listMemories } from './memory'
import { toZoned, fromZoned } from './nlp/tz'
import { nextRunAt } from './workflow/schedule'

const NOW = new Date(2026, 11, 6, 9, 0, 0)          // Sunday 6 Dec 2026, 09:00 (device zone)
const say = (t: string, now = NOW) => handleMessage(t, { now })
const TOMORROW = '2026-12-07'
const dk = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW)
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); window.location.hash = '#/'
  await useApp.getState().reload(); await usePA.getState().load(); setPreprocessor(null)
  setNavigator((to) => { window.location.hash = `#${to}` }); await startAgent()
  for (const w of await engine.list()) await engine.remove(w.id)
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe('Thanglish reminders', () => {
  it('"Naalaikku QMS dept poganum, bug fix pannanum. Morning nyabagapaduthu." with no morning time saved → asks for the time, saves nothing yet', async () => {
    const r = await say('Naalaikku QMS dept poganum, bug fix pannanum. Morning nyabagapaduthu.')
    expect(r.text).toMatch(/morning-na eppo|time sollunga/i); expect(usePA.getState().reminders).toHaveLength(0)
    const r2 = await say('8 manikku'); expect(r2.ok).toBe(true)
    const rem = usePA.getState().reminders; expect(rem).toHaveLength(1)
    expect(rem[0].title).toBe('Visit QMS department & Bug fix'); expect(dk(rem[0].at)).toBe(`${TOMORROW} 08:00`)
    expect(r2.text).toMatch(/QMS department/)
  })
  it('uses the configured morning reminder time and answers in Thanglish', async () => {
    await useApp.getState().patchSettings({ morningReminderTime: '08:30' })
    const r = await say('Naalaikku QMS dept poganum, bug fix pannanum. Morning nyabagapaduthu.')
    expect(r.ok).toBe(true); expect(r.text).toMatch(/^Seri! Naalaikku morning 8:30 AM/); expect(r.text).toMatch(/reminder set panniten/)
    expect(dk(usePA.getState().reminders[0].at)).toBe(`${TOMORROW} 08:30`)
  })
  it('follow-up context: "Naalaikku QMS poganum." then "Morning remind pannu." reminds about QMS', async () => {
    await useApp.getState().patchSettings({ morningReminderTime: '08:00' })
    const a = await say('Naalaikku QMS poganum.'); expect(a.text).toMatch(/remind pannanuma/i); expect(usePA.getState().reminders).toHaveLength(0)     // a statement is not a reminder
    const b = await say('Morning remind pannu.'); expect(b.ok).toBe(true)
    const rem = usePA.getState().reminders; expect(rem).toHaveLength(1); expect(rem[0].title).toBe('Visit QMS'); expect(dk(rem[0].at)).toBe(`${TOMORROW} 08:00`)
  })
  it('"Innum 30 minutes la remind pannu" asks what for, then sets a reminder 30 minutes from now', async () => {
    const a = await say('Innum 30 minutes la remind pannu'); expect(a.text).toMatch(/Enna-ku remind/i)
    const b = await say('Bank poganum'); expect(b.ok).toBe(true)
    const rem = usePA.getState().reminders; expect(rem).toHaveLength(1); expect(rem[0].at).toBe(NOW.getTime() + 30 * 60000); expect(rem[0].title).toBe('Visit Bank')
  })
  it('never creates the same reminder twice', async () => {
    await useApp.getState().patchSettings({ morningReminderTime: '08:00' })
    await say('Naalaikku bug fix pannanum morning remind pannu'); const again = await say('Naalaikku bug fix pannanum morning remind pannu')
    expect(usePA.getState().reminders).toHaveLength(1); expect(again.text).toMatch(/already irukku/i)
  })
  it('a time that has already passed is refused honestly', async () => {
    const r = await say('Innaikku kaalaila 7 manikku bug fix pannanum remind pannu'); expect(r.ok).toBe(false); expect(usePA.getState().reminders).toHaveLength(0); expect(r.text).toMatch(/poiduchu/i)
  })
  it('replies in English to English and in Tamil script to Tamil script', async () => {
    await useApp.getState().patchSettings({ morningReminderTime: '08:00' })
    const en = await say('Remind me to call Sam tomorrow at 10 AM'); expect(en.text).toMatch(/^Done|reminder/i); expect(en.text).not.toMatch(/panniten/)
    const ta = await say('நாளைக்கு காலை QMS போகணும் நினைவூட்டு'); expect(ta.ok).toBe(true); expect(ta.text).toMatch(/நினைவூட்டல்/)
  })
  it('respects the language setting and the brief style', async () => {
    await useApp.getState().patchSettings({ morningReminderTime: '08:00', replyLang: 'en', replyStyle: 'brief' })
    const r = await say('Naalaikku bug fix pannanum morning remind pannu'); expect(r.text).toMatch(/^Done|^I’ve set|reminder for/i); expect(r.text).not.toMatch(/^Seri!/); expect(r.text).not.toMatch(/panniten/)
  })
})

describe('Thanglish theme automations', () => {
  it('"Night aana automatic-ah dark mode ku maathu" creates a persistent daily 19:00 schedule, shown in the automation list', async () => {
    const r = await say('Night aana automatic-ah dark mode ku maathu.')
    expect(r.ok).toBe(true); expect(r.text).toMatch(/Dark mode automation set panniten/); expect(r.text).toMatch(/19:00/)
    const ws = await engine.list(); expect(ws).toHaveLength(1)
    expect(ws[0].enabled).toBe(true); expect(ws[0].trigger).toMatchObject({ type: 'schedule', time: '19:00', days: [] }); expect(ws[0].steps[0]).toMatchObject({ action: 'changeTheme', params: { theme: 'dark' } }); expect(ws[0].nextRunAt).toBeGreaterThan(NOW.getTime())
  })
  it('persists: a fresh read of the database still has the schedule', async () => {
    await say('Morning automatic-ah light mode ku maathu.'); await closeDb(); dropContextCache()
    expect((await engine.list()).map((w) => w.source)).toEqual(['theme:light'])
  })
  it('both themes in one sentence; asking again updates instead of duplicating', async () => {
    const r = await say('Daily night dark mode and morning light mode automatic-ah change aaganum.'); expect(r.ok).toBe(true)
    expect((await engine.list()).map((w) => w.source).sort()).toEqual(['theme:dark', 'theme:light'])
    const again = await say('Night aana automatic-ah dark mode ku maathu.'); expect(again.text).toMatch(/already active/i); expect(await engine.list()).toHaveLength(2)
  })
  it('uses the times from Settings, and an explicit time wins', async () => {
    await useApp.getState().patchSettings({ nightModeTime: '20:30' })
    await say('Night aana dark mode podu'); expect((await engine.list())[0].trigger).toMatchObject({ time: '20:30' })
    await say('raathri 9 manikku dark mode automatic-ah podu'); const w = (await engine.list())[0]; expect(w.trigger).toMatchObject({ time: '21:00' }); expect(await engine.list()).toHaveLength(1)
  })
  it('scheduler execution: at 19:00 the dark theme is really switched on, and the run is recorded', async () => {
    await useApp.getState().patchSettings({ theme: 'light' }); await say('Night aana automatic-ah dark mode ku maathu.')
    const at = new Date(2026, 11, 6, 19, 0, 5).getTime()
    await engine.tick(at)
    expect(useApp.getState().settings.theme).toBe('dark')
    const runs = await engine.runs(); expect(runs).toHaveLength(1); expect(runs[0].status).toBe('completed'); expect(runs[0].steps[0].status).toBe('completed')
    await engine.tick(at + 3000); expect(await engine.runs()).toHaveLength(1)                  // not run twice for the same slot
  })
  it('the morning schedule turns light mode back on', async () => {
    await say('Morning automatic-ah light mode ku maathu.'); await useApp.getState().patchSettings({ theme: 'dark' })
    await engine.tick(new Date(2026, 11, 7, 7, 0, 5).getTime()); expect(useApp.getState().settings.theme).toBe('light')
  })
  it('pause, and the paused schedule does not run', async () => {
    await say('Night aana automatic-ah dark mode ku maathu.'); const w = (await engine.list())[0]; await engine.setEnabled(w.id, false)
    await useApp.getState().patchSettings({ theme: 'light' }); await engine.tick(new Date(2026, 11, 6, 19, 0, 5).getTime())
    expect(useApp.getState().settings.theme).toBe('light'); expect(await engine.runs()).toHaveLength(0)
  })
  it('a failing step is recorded as failed and nothing is claimed', async () => {
    await say('Night aana automatic-ah dark mode ku maathu.'); const w = (await engine.list())[0]
    await engine.save({ ...w, steps: [{ ...w.steps[0], params: { theme: 'purple' } }] })
    await engine.tick(new Date(2026, 11, 6, 19, 0, 5).getTime()); const runs = await engine.runs(); expect(runs[0].status).toBe('failed'); expect(useApp.getState().settings.theme).not.toBe('purple')
  })
  it('"dark mode podu" with no schedule words changes the theme right now', async () => {
    await useApp.getState().patchSettings({ theme: 'light' }); const r = await say('dark mode podu'); expect(r.ok).toBe(true); expect(useApp.getState().settings.theme).toBe('dark'); expect(await engine.list()).toHaveLength(0)
  })
  it('schedules are time-zone aware: 19:00 in Kolkata is 13:30 UTC', () => {
    const next = nextRunAt({ type: 'schedule', time: '19:00', days: [], tz: 'Asia/Kolkata' }, Date.UTC(2026, 11, 6, 3, 0, 0))
    expect(new Date(next!).toISOString()).toBe('2026-12-06T13:30:00.000Z')
    const z = toZoned(new Date(Date.UTC(2026, 11, 6, 13, 30)), 'Asia/Kolkata'); expect([z.getHours(), z.getMinutes()]).toEqual([19, 0])
    expect(fromZoned(new Date(2026, 11, 6, 19, 0), 'Asia/Kolkata').toISOString()).toBe('2026-12-06T13:30:00.000Z')
  })
})

describe('Thanglish tasks, questions and memory', () => {
  it('"Intha task mudichiten" completes the task that was just discussed', async () => {
    await say('Add a task to write report'); const t = usePA.getState().tasks[0]; expect(t.done).toBe(false)
    const r = await say('Intha task mudichiten'); expect(r.ok).toBe(true); expect(usePA.getState().tasks.find((x) => x.id === t.id)!.done).toBe(true); expect(r.text).toMatch(/complete-nu mark panniten/)
  })
  it('without a known task it asks which one', async () => { expect((await say('Intha task mudichiten')).text).toMatch(/Edha task/i) })
  it('"Innaikku enna work irukku?" lists today’s real tasks, events and reminders', async () => {
    await usePA.getState().addTask({ title: 'Pay rent', due: '2026-12-06' }); await usePA.getState().addEvent({ title: 'Team call', date: '2026-12-06', start: '10:00' })
    const r = await say('Innaikku enna work irukku?'); expect(r.text).toMatch(/Pay rent/); expect(r.text).toMatch(/Team call/)
    expect((await say('Naalaikku enna irukku?')).text).toMatch(/Naalaikku onnum plan illa/)
  })
  it('"Indha note save pannu" asks for the text, then saves exactly what was said', async () => {
    const a = await say('Indha note save pannu'); expect(a.text).toMatch(/Enna note/i); expect(usePA.getState().notes).toHaveLength(0)
    await say('Milk vaanga venum'); expect(usePA.getState().notes.map((n) => n.title).join()).toMatch(/Milk/)
  })
  it('remembers the language you write in, visibly, and a deleted memory is not re-learned', async () => {
    await say('Naalaikku QMS poganum.'); const m = await listMemories(); expect(m.some((x) => x.key === 'Preferred language' && /Thanglish/.test(x.value) && x.source === 'learned')).toBe(true)
    const { deleteMemory } = await import('./memory'); await deleteMemory(m.find((x) => x.key === 'Preferred language')!.id)
    await say('Naalaikku QMS poganum.'); expect((await listMemories()).some((x) => x.key === 'Preferred language')).toBe(false)
  })
  it('explicit memory is kept apart from reminders', async () => {
    const r = await say('remember that I prefer Thanglish replies'); expect(r.ok).toBe(true)
    expect((await listMemories()).map((x) => x.value)).toContain('I prefer Thanglish replies'); expect(usePA.getState().reminders).toHaveLength(0)
  })
  it('forgetting asks for confirmation first', async () => {
    await say('remember that I like tea'); const r = await say('forget tea'); expect(r.pendingConfirm).toBe(true); expect(await listMemories()).toHaveLength(1)
    await say('yes'); expect(await listMemories()).toHaveLength(0)
  })
  it('plain English still works exactly as before', async () => {
    const r = await say('Remind me to call Sam tomorrow'); expect(r.text).toMatch(/what time/i)
  })
  it('unknown Thanglish gets a Thanglish "I did not understand", not a made-up action', async () => {
    const before = usePA.getState().reminders.length; const r = await say('seri paakalam'); expect(r.ok).not.toBe(true); expect(usePA.getState().reminders).toHaveLength(before)
  })
})
