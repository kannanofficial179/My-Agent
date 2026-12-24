/** Things people actually say to Bobo. Each case is a message and what must (or must not) happen. */
import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { setNavigator } from './nav'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { startAgent } from './index'
import { correctText } from './nlp/fuzzy'

const NOW = new Date(2026, 11, 16, 10, 0, 0)          // Wednesday 16 Dec 2026, 10:00
const say = (t: string) => handleMessage(t, { now: NOW })
const snapshot = () => {
  const s = usePA.getState()
  return { tasks: s.tasks.length, notes: s.notes.length, reminders: s.reminders.length, alarms: s.alarms.length, events: s.events.length, theme: useApp.getState().settings.theme, at: window.location.hash }
}

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); window.location.hash = '#/'
  await useApp.getState().reload(); await usePA.getState().load(); setPreprocessor(null)
  setNavigator((to) => { window.location.hash = `#${to}` }); await startAgent()
})

describe('small talk gets an answer, not a web search', () => {
  it.each([
    ['what are you doing', /waiting to help/], ['how old are you', /software/], ['can you speak tamil', /Thanglish/], ['i had a bad day', /rough/], ['i am happy today', /good to hear|Love that/],
    ['you are stupid', /Sorry/], ['you are not working', /Sorry/], ['good night bobo', /Good night/], ['nice to meet you', /Nice to meet you/], ['are you there', /I’m here/],
    ['sing a song', /can’t sing/], ['what is your favourite game', /Chess/], ['do you like me', /Of course/], ['motivate me', /five minutes|feel ready/], ['i feel lazy', /ten minutes/],
    ['i am hungry', /food/], ['i cant sleep', /calm/], ['talk to me', /listening/], ['lets chat', /listening/], ['what do you think', /About what/],
    ['why', /wasn’t clear/], ['???', /listening/], ['hmm ok', /Okay/], ['ok thanks', /welcome|Anytime|Happy|No problem/], ['okay what can you do', /can/i],
  ])('%s', async (q, re) => {
    const r = await say(q); expect(r.text).toMatch(re); expect(r.text).not.toMatch(/Allow web search|didn’t quite get|Yes to what/)
  })
})

describe('questions about the date and the app', () => {
  it.each([
    ['what is the time now bro', /10:00 am/], ['what day is tomorrow', /Thursday, 17 December 2026/], ['what is todays date', /Wednesday,? 16 December 2026/], ['which month is this', /December/], ['what year is it', /2026/],
    ['how many days until new year', /16 days/], ['whats 18% of 500', /= 90/], ['is dark mode on', /light mode/], ['what games do you have', /Sudoku/], ['is my data safe', /on this device/],
    ['do you work offline', /no internet/], ['how many tasks do i have', /no tasks/], ['how many notes do i have', /don’t have any notes/], ['what alarms do i have', /no alarms/],
    ['whats on my calendar today', /nothing on your calendar today/], ['am i free tomorrow', /nothing on your calendar tomorrow/], ['how many songs do i have', /library is empty/],
  ])('%s', async (q, re) => { expect((await say(q)).text).toMatch(re) })

  it('counts and names what is really saved', async () => {
    await say('add task buy milk'); await say('add task call bank')
    const r = await say('how many tasks do i have')
    expect(r.text).toContain('2 tasks'); expect(r.text).toContain('Buy milk'); expect(r.text).toContain('Call bank')
  })
})

describe('asking how is not asking to do it', () => {
  it.each([
    ['how do i play chess', /let’s play chess/], ['how do i change the theme', /dark mode/], ['how do i add a task', /add task buy milk/], ['how do i create a note', /take a note/],
    ['how do i set a reminder', /remind me to/], ['how do i delete all my notes', /always ask/], ['how do i share a file', /QR/], ['how do i lock a page', /PIN/],
    ['how do i add a song', /paste/], ['how do i backup my data', /Export/], ['what is a reminder', /time you choose/], ['what is a task', /to-do list/],
  ])('%s', async (q, re) => {
    const before = snapshot(); const r = await say(q)
    expect(r.text).toMatch(re); expect(r.pendingConfirm).toBeFalsy(); expect(snapshot()).toEqual(before)
  })
})

describe('nothing happens when nothing was asked for', () => {
  it.each(["i don't want to play chess", "don't remind me to call mom", "please don't delete all my notes", 'do not play music', "don't switch to dark mode", 'i dont want to add a task',
    'i need to sleep', 'i need to talk to you', 'i need to know the time', 'i did nothing today', 'my friend asked me to play chess', 'can you delete notes',
  ])('%s', async (q) => {
    const before = snapshot(); const r = await say(q)
    expect(r.pendingConfirm).toBeFalsy(); expect(snapshot()).toEqual(before)
  })
  it('“don’t let me forget” is still a reminder request', async () => {
    expect((await say("don't let me forget to call mom")).text).toMatch(/What time/)
  })
})

describe('commands said the everyday way', () => {
  it.each([['add buy milk to my list', 'Buy milk'], ['new task finish bca project', 'Finish bca project'], ['add task buy cake', 'Buy cake']])('%s', async (q, title) => {
    await say(q); expect(usePA.getState().tasks.map((t) => t.title)).toEqual([title])
  })
  it('note: …', async () => { await say('note: college fees due friday'); expect(usePA.getState().notes).toHaveLength(1) })
  it('schedule a meeting makes an event, not a day plan', async () => {
    await say('schedule meeting with sir tomorrow at 3pm'); expect(usePA.getState().events).toMatchObject([{ date: '2026-12-17', start: '15:00' }])
  })
  it('dark mode, on its own', async () => { expect((await say('dark mode')).text).toMatch(/dark/i); expect(useApp.getState().settings.theme).toBe('dark') })
  it('open share', async () => { await say('open share'); expect(window.location.hash).toBe('#/share') })
  it.each(['talk', 'cake', 'more', 'love', 'shop', 'walk', 'park', 'right', 'very'])('the spell-corrector leaves “%s” alone', (w) => { expect(correctText(w)).toBe(w) })
  it('…and still fixes real typos', () => { expect(correctText('remnd me tommorow')).toBe('remind me tomorrow') })
})

describe('it follows the conversation', () => {
  it.each(['am', 'AM', 'a.m.'])('“7 AM or 7 PM?” → “%s”', async (answer) => {
    await say('set an alarm'); expect((await say('7')).text).toMatch(/7 AM or 7 PM/)
    await say(answer); expect(usePA.getState().alarms).toMatchObject([{ time: '07:00' }])
  })
  it('“pm” too', async () => { await say('set an alarm'); await say('7'); await say('pm'); expect(usePA.getState().alarms).toMatchObject([{ time: '19:00' }]) })
  it('“delete it” asks first, then deletes the task just added', async () => {
    await say('add task study maths')
    const r = await say('delete it'); expect(r.pendingConfirm).toBe(true); expect(usePA.getState().tasks).toHaveLength(1)
    await say('yes'); expect(usePA.getState().tasks).toHaveLength(0)
  })
  it('“delete it” after a note asks first', async () => {
    await say('take a note'); await say('buy a new charger')
    expect((await say('delete it')).pendingConfirm).toBe(true); expect(usePA.getState().notes).toHaveLength(1)
  })
  it('“delete it” doesn’t reach back past the last thing talked about', async () => {
    await say('add task study maths'); await say('what alarms do i have')
    const r = await say('delete it'); expect(r.pendingConfirm).toBeFalsy(); expect(r.text).toMatch(/which one/); expect(usePA.getState().tasks).toHaveLength(1)
  })
  it('“actually make it …” renames the task just added', async () => {
    await say('add task buy milk')
    expect((await say('actually make it buy bread')).text).toContain('Buy bread')
    expect(usePA.getState().tasks.map((t) => t.title)).toEqual(['Buy bread'])
  })
  it('“another one” after a joke is another joke', async () => {
    const first = (await say('tell me a joke')).text; const second = await say('another one')
    expect(second.text).not.toBe(first); expect(second.text).not.toMatch(/didn’t quite get/)
  })
  it('“and the date?” after the time', async () => { await say('what time is it'); expect((await say('and the date?')).text).toMatch(/16 December/) })
  it('“explain more” is about the topic just explained', async () => {
    await say('what is stalemate'); expect((await say('explain more')).text).toMatch(/Stalemate/)
  })
  it('a lone “ok” with nothing pending is not a yes', async () => { expect((await say('ok')).text).not.toMatch(/Yes to what/) })
})

describe('adding a task by chat', () => {
  it.each([
    ['add a task pay rent high priority', 'Pay rent', 'high'],
    ['add a task renew passport with low priority', 'Renew passport', 'low'],
    ['add a task call mom', 'Call mom', 'normal'],
  ])('%s', async (msg, title, priority) => {
    await say(msg)
    const t = usePA.getState().tasks.at(-1)
    expect(t?.title).toBe(title); expect(t?.priority).toBe(priority)
  })
  it('says tomorrow, never a raw date', async () => {
    const r = await handleMessage('add task call dentist tomorrow', { now: new Date() })          // the reply words the day from the real clock
    expect(r.text).toMatch(/for (today|tomorrow)/); expect(r.text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })
})
