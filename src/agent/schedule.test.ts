import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { workflowPreprocess } from './workflow/chat'
import { engine } from './workflow/engine'
import { parseSchedule, readClock } from './schedule'

const say = (t: string) => handleMessage(t, { now: new Date(2026, 11, 7, 10) })
const times = async () => (await engine.list()).map((w) => (w.trigger.type === 'schedule' ? w.trigger.time : ''))
beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); localStorage.clear(); setPreprocessor(workflowPreprocess)
  await useApp.getState().reload(); await usePA.getState().load()
})

describe('same meaning, same result', () => {
  it.each(['Every morning at 6 switch to dark mode.', 'Daily 6 AM enable dark theme.', "Morning 6 o'clock dark mode podu.", 'Kaalaila 6 manikku dark theme activate pannu.', '6 AM daily dark mode schedule pannu.'])('%s', async (q) => {
    expect(parseSchedule(q)).toMatchObject({ slots: [{ time: '06:00', actions: [{ kind: 'theme', theme: 'dark' }] }] })
    await say(q); const w = await engine.list(); expect(w).toHaveLength(1); expect(w[0].trigger).toMatchObject({ time: '06:00', days: [], tz: useApp.getState().settings.timezone }); expect(useApp.getState().settings.timezone).toMatch(/Asia.(Kolkata|Calcutta)/)
  })
  it.each(['Show my tasks every morning at 8', 'Daily morning 8 manikku tasks kaatu', 'Everyday kaalaila 8 en work list show pannu'])('%s', (q) => expect(parseSchedule(q)).toMatchObject({ slots: [{ time: '08:00', actions: [{ kind: 'summary' }] }] }))
})
describe('time rules', () => {
  it.each([['every evening at 6', '18:00'], ['every night at 10', '22:00'], ['morning 6', '06:00'], ['6 pm', '18:00'], ['06:00', '06:00'], ['18:00', '18:00'], ['6 in the morning', '06:00'], ['night 12', '00:00'], ['morning 6 pm', '18:00']])('%s → %s', (q, t) => expect(readClock(q).time).toBe(t))
  it('a bare 6 is asked about, then saved from the answer', async () => {
    const r = await say('Every day at 6 dark mode'); expect(r.text).toMatch(/6 AM or 6 PM/); expect(await engine.list()).toHaveLength(0)
    await say('6 AM'); expect(await times()).toEqual(['06:00'])
  })
  it('morning never becomes PM: with no clock time the morning default is used', async () => { await say('Everyday morning dark theme automatic-ah change aaganum'); const [t] = await times(); expect(t < '12:00').toBe(true) })
  it('monthly without a day of the month is asked about, not guessed', async () => { const r = await say('Every month show my tasks at 8 AM'); expect(r.ok).toBe(false); expect(await engine.list()).toHaveLength(0) })
})
describe('several actions and follow-ups', () => {
  it('two times make two schedules', async () => { await say('Every morning at 6 light mode and every evening at 6 dark mode'); expect((await times()).sort()).toEqual(['06:00', '18:00']) })
  it('one time, three actions: asks once, then saves one automation', async () => {
    const r = await say('Every morning at 6 show my tasks, switch light mode and remind me about QMS'); expect(r.pendingConfirm).toBe(true); expect(await engine.list()).toHaveLength(0)
    await say('yes'); const [w] = await engine.list(); expect(w.steps.map((s) => s.action).sort()).toEqual(['changeTheme', 'createReminder', 'showDailySummary'])
    expect((await say('Every morning at 6 show my tasks, switch light mode and remind me about QMS')).text).toMatch(/already exists/)
  })
  it('music or a page on a schedule waits for its day instead of starting at once', async () => {
    const r = await say('Every Sunday at 9 am show my weekly report and then play my favourite songs'); expect(r.pendingConfirm).toBe(true); expect(r.text).toMatch(/Sun at 9:00/)
    await say('no'); expect((await say('Every Sunday, prepare a report and then open my Tamil music playlist')).text).toMatch(/What time/)
    const t = await say('9 am'); expect(t.pendingConfirm).toBe(true); expect(await engine.list()).toHaveLength(0)
  })
  it('also / change it / make it PM / cancel that', async () => {
    await say('Every morning at 6 show my tasks'); await say('yes')
    await say('Also light mode'); expect((await engine.list())[0].steps.map((s) => s.action)).toEqual(['showDailySummary', 'changeTheme'])
    await say('Change it to 7'); expect(await times()).toEqual(['07:00'])
    await say('Make it 6 PM instead'); expect(await times()).toEqual(['18:00'])
    await say('Cancel that'); expect(await engine.list()).toHaveLength(0)
  })
})
