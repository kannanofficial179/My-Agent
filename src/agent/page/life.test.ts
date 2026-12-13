import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '@/db/db'
import { useLife } from '@/life/store'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { dateKey } from '@/pa/logic'
import { dropContextCache } from '../context'
import { handleMessage, setPreprocessor } from '../dialogue'
import { setNavigator } from '../nav'
import { clearPage, publishPage } from './context'
import { clock } from './life'

const ask = (t: string) => handleMessage(t)
const reset = () => useLife.setState({ loaded: false, rules: [], ruleEntries: [], routines: [], completions: [] })
beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); clearPage(); sessionStorage.clear(); setPreprocessor(null); window.location.hash = '#/'; reset()
  await useApp.getState().reload(); await usePA.getState().load(); setNavigator((to) => { window.location.hash = `#${to}` }); await getDb()
})

describe('clock', () => {
  it('reads times and refuses bare numbers', () => {
    expect(clock('6 pm')).toBe('18:00'); expect(clock('at 6:30 am')).toBe('06:30'); expect(clock('18:45')).toBe('18:45'); expect(clock('12 am')).toBe('00:00'); expect(clock('banana')).toBeNull(); expect(clock('6')).toBeNull()
  })
})

describe('Bobo and personal rules', () => {
  it('creates a real rule, and a repeat does not duplicate it', async () => {
    const r = await ask('Create a no smoking rule')
    expect(r.ok).toBe(true)
    expect(useLife.getState().rules.map((x) => x.title)).toEqual(['No smoking'])
    await ask('create a no smoking rule')
    expect(useLife.getState().rules).toHaveLength(1)
    const stored = await (await getDb()).getAll('personalRules'); expect(stored).toHaveLength(1)
  })
  it('records followed and missed days, answers consistency, and lists the most missed', async () => {
    await ask('create a no sugar rule'); await ask('create a read daily rule')
    await ask('I followed my no sugar rule'); await ask('I missed my read daily rule')
    const key = dateKey(new Date())
    expect(useLife.getState().ruleEntries.map((e) => [e.ruleTitle, e.status, e.date])).toEqual(expect.arrayContaining([['No sugar', 'followed', key], ['Read daily', 'missed', key]]))
    expect((await ask('how consistent was I with my rules this week?')).text).toMatch(/followed 1 of 2/)
    expect((await ask('show my most frequently missed rules')).text).toMatch(/Read daily/)
  })
  it('pauses a rule for three days and then resumes it', async () => {
    await ask('create a workout rule')
    const r = await ask('pause my workout rule for three days')
    expect(r.ok).toBe(true)
    const rule = useLife.getState().rules[0]; expect(rule.status).toBe('paused'); expect(rule.pausedUntil).toBeTruthy()
    await ask('resume my workout rule'); expect(useLife.getState().rules[0].status).toBe('active')
  })
  it('asks which rule when the name matches two, and changes nothing', async () => {
    await ask('create a no alcohol at parties rule'); await ask('create a no alcohol on weekdays rule')
    const r = await ask('I followed my no alcohol rule')
    expect(r.ok).toBe(false); expect(r.text).toMatch(/Which rule/); expect(useLife.getState().ruleEntries).toHaveLength(0)
  })
  it('deleting needs confirmation and keeps history', async () => {
    await ask('create a no sugar rule'); await ask('I followed my no sugar rule')
    const r = await ask('delete my no sugar rule')
    expect(r.pendingConfirm).toBe(true); expect(useLife.getState().rules).toHaveLength(1)
    await ask('yes'); expect(useLife.getState().rules).toHaveLength(0); expect(useLife.getState().ruleEntries).toHaveLength(1)
  })
  it('acts on the rule that is open, and not on a stale one', async () => {
    await ask('create a meditate rule'); await ask('create a journal rule')
    const [a, b] = useLife.getState().rules
    publishPage('rules', { entity: { type: 'rule', id: a.id, name: a.title } })
    await ask('I followed this'); expect(useLife.getState().ruleEntries.map((e) => e.ruleId)).toEqual([a.id])
    clearPage(); publishPage('rules', { entity: { type: 'rule', id: b.id, name: b.title } })
    await ask('I missed it'); expect(useLife.getState().ruleEntries.find((e) => e.ruleId === b.id)?.status).toBe('missed')
  })
})

describe('Bobo and daily routines', () => {
  it('adds a step to a part-of-day routine, but asks for the time rather than inventing one', async () => {
    const r1 = await ask('add reading to my evening routine'); expect(r1.ok).toBe(false); expect(useLife.getState().routines).toHaveLength(0)
    const r2 = await ask('add reading to my evening routine at 8 pm'); expect(r2.ok).toBe(true)
    expect(useLife.getState().routines).toMatchObject([{ name: 'Reading', category: 'Evening Routine', start: '20:00' }])
  })
  it('does not make up the contents of “create a morning routine”', async () => {
    const r = await ask('create a morning routine'); expect(r.text).toMatch(/won’t guess/); expect(useLife.getState().routines).toHaveLength(0)
  })
  it('shows today, marks complete, moves it, and reports misses', async () => {
    await ask('add workout to my morning routine at 6 am')
    expect((await ask('show today’s routine')).text).toMatch(/0 of 1/)
    await ask('mark workout complete'); expect(useLife.getState().completions).toMatchObject([{ routineName: 'Workout', status: 'done' }])
    expect((await ask('show today’s routine')).text).toMatch(/1 of 1/)
    const mv = await ask('move my workout to 6 pm'); expect(mv.ok).toBe(true); expect(useLife.getState().routines[0].start).toBe('18:00')
  })
  it('offers to reschedule after a miss, and changes nothing until asked', async () => {
    await ask('add workout to my morning routine at 6 am')
    const r = await ask('I missed my workout')
    expect(r.text).toMatch(/wasn’t completed today\. Would you like to reschedule it/); expect(useLife.getState().routines[0].start).toBe('06:00')
    await ask('Move Workout to 6 PM'); expect(useLife.getState().routines[0].start).toBe('18:00')
  })
  it('lets other flows keep names that are not routines', async () => {
    await ask('add workout to my morning routine at 6 am')
    await ask('add a task buy milk'); const r = await ask('mark buy milk done')
    expect(useLife.getState().completions).toHaveLength(0); expect(r.text).not.toMatch(/routine/i)
  })
  it('updates the routine that is open', async () => {
    await ask('add stretch to my morning routine at 6 am'); const rt = useLife.getState().routines[0]
    publishPage('routines', { entity: { type: 'routine', id: rt.id, name: rt.name } })
    await ask('add reading to this routine'); expect(useLife.getState().routines[0].description).toBe('Reading')
    await ask('move it to 7 am'); expect(useLife.getState().routines[0].start).toBe('07:00')
  })
})
