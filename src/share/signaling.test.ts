import { describe, it, expect, beforeEach } from 'vitest'
import { newRoomCode, cleanCode, validCode, prettyCode, guessLock, recordGuess, CODE_LEN } from './signaling'

describe('short codes', () => {
  beforeEach(() => localStorage.clear())
  it('makes 8-symbol valid codes that differ', () => {
    const a = newRoomCode(); const b = newRoomCode()
    expect(a).toHaveLength(CODE_LEN); expect(validCode(a)).toBe(true); expect(a).not.toBe(b)
  })
  it('cleans typed input and formats with a dash', () => {
    const c = newRoomCode()
    expect(cleanCode(prettyCode(c).toLowerCase())).toBe(c)
    expect(prettyCode('ABCD2345')).toBe('ABCD-2345')
  })
  it('locks entry after five wrong guesses and not before', () => {
    for (let i = 0; i < 4; i++) recordGuess(true)
    expect(guessLock()).toBe(0)
    recordGuess(true)
    expect(guessLock()).toBeGreaterThan(0)
  })
})
