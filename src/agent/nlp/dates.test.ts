import { describe, it, expect } from 'vitest'
import { fmtWhen, mergeWhen, parseTimeAnswer, parseWhen, resolveWhen } from './dates'
import { correctText, correctWord, distance } from './fuzzy'

const now = new Date(2026, 11, 6, 15, 30)         // Sunday 6 Dec 2026, 15:30 local time
const at = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi)
const resolve = (s: string) => resolveWhen(parseWhen(s, now), now)

describe('natural-language dates and times', () => {
  it('"tomorrow at 10 AM" is a complete, concrete moment', () => {
    const r = resolve('remind me to buy a spoon tomorrow at 10 AM'); expect(r.missing).toBeNull(); expect(r.at).toEqual(at(2026, 12, 7, 10, 0))
  })
  it('understands several phrasings of the same time', () => {
    for (const s of ['tomorrow at 10am', 'tomorrow 10:00 am', 'tomorrow at 10 a.m.', 'tomorrow @ 10 AM']) expect(resolve(s).at, s).toEqual(at(2026, 12, 7, 10, 0))
    expect(resolve('tomorrow at 18:30').at).toEqual(at(2026, 12, 7, 18, 30)); expect(resolve('tomorrow at noon').at).toEqual(at(2026, 12, 7, 12, 0)); expect(resolve('tomorrow at 12 am').at).toEqual(at(2026, 12, 7, 0, 0))
  })
  it('never invents a missing time: "tomorrow evening" and "tomorrow" ask for it', () => {
    expect(resolve('call my friend tomorrow evening').missing).toBe('time'); expect(resolve('buy milk tomorrow').missing).toBe('time'); expect(resolve('buy milk').missing).toBe('time')
    expect(resolve('buy milk tomorrow evening').parsed.partOfDay).toBe('evening')
  })
  it('flags an ambiguous hour ("at 6") instead of guessing am/pm, unless the part of day says which', () => {
    expect(resolve('tomorrow at 6').missing).toBe('ampm'); expect(resolve('tomorrow evening at 6').at).toEqual(at(2026, 12, 7, 18, 0)); expect(resolve('tomorrow morning at 6').at).toEqual(at(2026, 12, 7, 6, 0))
    expect(resolve('at 6 pm').at).toEqual(at(2026, 12, 6, 18, 0))
  })
  it('a bare time means the next time it occurs', () => {
    expect(resolve('at 4 pm').at).toEqual(at(2026, 12, 6, 16, 0))            // still ahead today
    expect(resolve('at 9 am').at).toEqual(at(2026, 12, 7, 9, 0))              // already passed today → tomorrow
  })
  it('weekdays, offsets, tonight and calendar dates', () => {
    expect(resolve('on friday at 9 am').at).toEqual(at(2026, 12, 11, 9, 0)); expect(resolve('monday at 8 am').at).toEqual(at(2026, 12, 7, 8, 0)); expect(resolve('next sunday at 8 am').at).toEqual(at(2026, 12, 13, 8, 0))
    expect(resolve('in 30 minutes').at).toEqual(at(2026, 12, 6, 16, 0)); expect(resolve('in an hour').at).toEqual(at(2026, 12, 6, 16, 30)); expect(resolve('in 2 hours').at).toEqual(at(2026, 12, 6, 17, 30))
    expect(resolve('tonight at 9').at).toEqual(at(2026, 12, 6, 21, 0)); expect(resolve('on 12 december at 9 am').at).toEqual(at(2026, 12, 12, 9, 0)); expect(resolve('january 5 at 7 pm').at).toEqual(at(2027, 1, 5, 19, 0))
    expect(resolve('day after tomorrow at 7 pm').at).toEqual(at(2026, 12, 8, 19, 0))
  })
  it('follow-up answers merge into what was already understood', () => {
    const prev = parseWhen('tomorrow', now)
    const merged = mergeWhen(prev, parseTimeAnswer('10 AM', now)); expect(resolveWhen(merged, now).at).toEqual(at(2026, 12, 7, 10, 0))
    const evening = parseWhen('tomorrow evening', now); expect(resolveWhen(mergeWhen(evening, parseTimeAnswer('7', now, 'evening')), now).at).toEqual(at(2026, 12, 7, 19, 0))
    expect(resolveWhen(mergeWhen(prev, parseTimeAnswer('6', now)), now).missing).toBe('ampm')
  })
  it('friendly formatting', () => { expect(fmtWhen(at(2026, 12, 7, 10, 0), now)).toMatch(/^tomorrow at 10:00/) })
})

describe('typo repair', () => {
  it('fixes close misspellings of known words and leaves others alone', () => {
    expect(correctWord('tommorow')).toBe('tomorrow'); expect(correctWord('remnd')).toBe('remind'); expect(correctWord('sudkou')).toBe('sudoku'); expect(correctWord('minesweper')).toBe('minesweeper')
    expect(correctWord('spoon')).toBe('spoon'); expect(correctWord('banana')).toBe('banana'); expect(correctWord('lets')).toBe('lets'); expect(correctWord('chess')).toBe('chess')
    expect(correctText('Remnd me to buy a spoon tommorow')).toBe('remind me to buy a spoon tomorrow')
    expect(distance('kitten', 'sitting')).toBe(3); expect(distance('ab', 'ba')).toBe(1)
  })
})
