import { describe, expect, it } from 'vitest'
import { commandAfterWake, isStop, judge } from './wake'

describe('Bobo wake rules (sentences as the speech model returned them)', () => {
  it('takes the command said in the same breath', () => { expect(judge('bobo open notes', true)).toBe('open notes'); expect(commandAfterWake('hey bo bo play music')).toBe('play music') })
  it('a lone name the full recogniser misheard still wakes', () => { expect(judge('barber', true)).toBe(''); expect(judge('oh wow', true)).toBe(''); expect(judge('barber', false)).toBeNull() })
  it('ordinary speech is ignored even if the name recogniser fired', () => { expect(judge('the baby has a new ball and a robot', true)).toBeNull(); expect(judge('i told bobo about it', false)).toBeNull() })
  it('knows stop', () => { expect(isStop('stop listening')).toBe(true); expect(isStop('stop the music')).toBe(false) })
})
