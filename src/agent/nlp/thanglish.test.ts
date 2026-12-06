import { describe, expect, it } from 'vitest'
import { answerAsEnglish, detectLang, parseThanglish, tamilToLatin } from './thanglish'

const NOW = new Date(2026, 11, 6, 9, 0, 0)           // Sunday 6 Dec 2026, 09:00
const p = (t: string) => parseThanglish(t, NOW)!

describe('language detection', () => {
  it.each([
    ['Naalaikku morning remind pannu', 'thanglish'], ['Night aana dark mode podu', 'thanglish'], ['Enakku QMS department poganum', 'thanglish'], ['Intha task mudichiten', 'thanglish'],
    ['Innum 30 minutes la remind pannu', 'thanglish'], ['Indha note save pannu', 'thanglish'], ['Innaikku enna work irukku?', 'thanglish'], ['நாளைக்கு காலை நினைவூட்டு', 'ta'],
    ['Remind me to call Sam tomorrow at 10 AM', 'en'], ['switch to dark mode', 'en'], ['play my music', 'en'], ['What is the capital of France?', 'en'],
  ])('%s → %s', (t, l) => expect(detectLang(t)).toBe(l))
  it('spelling variants of the same word are the same word', () => { for (const t of ['nalaikku', 'naalaiku', 'Naalaikku', 'nalaiku']) expect(detectLang(`${t} remind pannu`)).toBe('thanglish') })
})

describe('Tamil script', () => {
  it('is transliterated so the same vocabulary works', () => {
    expect(tamilToLatin('நாளைக்கு')).toBe('naalaikku'); expect(tamilToLatin('காலை')).toBe('kaalai')
    const r = p('நாளைக்கு காலை நினைவூட்டு'); expect(r.intent).toBe('reminder'); expect(r.when.date).toBe('2026-12-07'); expect(r.when.partOfDay).toBe('morning')
  })
})

describe('reminders', () => {
  it('"Naalaikku morning remind pannu" → tomorrow morning, needs a title', () => { const r = p('Naalaikku morning remind pannu'); expect(r.intent).toBe('reminder'); expect(r.when.date).toBe('2026-12-07'); expect(r.when.partOfDay).toBe('morning'); expect(r.items).toEqual([]) })
  it('extracts both activities from one message and the date/part of day', () => {
    const r = p('Naalaikku QMS dept poganum, bug fix pannanum. Morning nyabagapaduthu.')
    expect(r.intent).toBe('reminder'); expect(r.items).toEqual(['Visit QMS department', 'Bug fix']); expect(r.when.date).toBe('2026-12-07'); expect(r.when.partOfDay).toBe('morning')
  })
  it('"Innum 30 minutes la remind pannu" is a relative time', () => { const r = p('Innum 30 minutes la remind pannu'); expect(r.intent).toBe('reminder'); expect(r.when.offsetMs).toBe(30 * 60000) })
  it('an intention without a remind word is a statement, not a reminder', () => { const r = p('Naalaikku QMS poganum.'); expect(r.intent).toBe('statement'); expect(r.items).toEqual(['Visit QMS']); expect(r.when.date).toBe('2026-12-07') })
  it('"Enakku QMS department poganum"', () => { const r = p('Enakku QMS department poganum'); expect(r.intent).toBe('statement'); expect(r.items).toEqual(['Visit QMS department']) })
  it('English times mixed in: "naalaikku 9 am remind pannu"', () => { const r = p('naalaikku 9 am call pannanum remind pannu'); expect(r.when.date).toBe('2026-12-07'); expect(r.when.time).toBe('09:00') })
  it('"8 manikku" with part of day', () => { const r = p('naalaikku kaalaila 8 manikku remind pannu'); expect(r.when.time).toBe('08:00') })
})

describe('theme automations', () => {
  it('night → dark, automatic', () => { const r = p('Night aana automatic-ah dark mode ku maathu.'); expect(r.intent).toBe('theme_auto'); expect(r.themes).toEqual([{ theme: 'dark' }]) })
  it('morning → light', () => { const r = p('Morning automatic-ah light mode ku maathu.'); expect(r.intent).toBe('theme_auto'); expect(r.themes).toEqual([{ theme: 'light' }]) })
  it('both in one message', () => { const r = p('Daily night dark mode and morning light mode automatic-ah change aaganum.'); expect(r.intent).toBe('theme_auto'); expect(r.themes?.map((x) => x.theme).sort()).toEqual(['dark', 'light']) })
  it('"Night aana dark mode podu" is an automation; a plain "dark mode podu" changes it now', () => {
    expect(p('Night aana dark mode podu').intent).toBe('theme_auto'); expect(p('dark mode podu').intent).toBe('theme_now')
  })
  it('an explicit time is kept', () => { const r = p('raathri 9 manikku dark mode automatic-ah podu'); expect(r.themes).toEqual([{ theme: 'dark', time: '21:00' }]) })
})

describe('other requests', () => {
  it('"Intha task mudichiten" → done', () => expect(p('Intha task mudichiten').intent).toBe('done'))
  it('"report mudichiten" names the task', () => { const r = p('report mudichiten'); expect(r.intent).toBe('done'); expect(r.query).toBe('report') })
  it('"Indha note save pannu" → save a note', () => expect(p('Indha note save pannu').intent).toBe('save_note'))
  it('"Innaikku enna work irukku?" → what is on today', () => { const r = p('Innaikku enna work irukku?'); expect(r.intent).toBe('whats_on'); expect(r.when.date).toBe('2026-12-06') })
  it('"Naalaikku enna irukku" → tomorrow', () => expect(p('Naalaikku enna irukku?').when.date).toBe('2026-12-07'))
  it('music', () => { expect(p('paatu podu').english).toBe('play my music'); expect(p('next paatu').english).toBe('next song') })
  it('yes / no answers', () => { expect(answerAsEnglish('aama')).toBe('yes'); expect(answerAsEnglish('seri')).toBe('yes'); expect(answerAsEnglish('venam')).toBe('no') })
  it('answers with a time: "morning 8 manikku"', () => expect(answerAsEnglish('kaalaila 8 manikku')).toMatch(/morning.*at 8/))
  it('plain English is left alone', () => { expect(parseThanglish('Remind me to call Sam tomorrow at 10 AM', NOW)).toBeNull(); expect(answerAsEnglish('10 AM')).toBe('10 AM') })
})
