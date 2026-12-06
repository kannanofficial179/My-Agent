import { describe, expect, it } from 'vitest'
import { recognize } from './nlp/intents'

const intent = (s: string) => recognize(s, new Date()).intent
describe('small talk', () => {
  it.each(['hi', 'Hi!', 'hello', 'hii', 'heyy', 'hey there', 'good morning', 'vanakkam', 'hola'])('greets: %s', (s) => expect(intent(s)).toBe('greeting'))
  it.each([['how are you', 'how_are_you'], ['hi how are you', 'how_are_you'], ['who are you', 'who'], ['what is your name', 'who'], ['tell me a joke', 'joke'],
    ['what time is it', 'time'], ['what is the date today', 'date'], ['bye', 'bye'], ['you are awesome', 'compliment'], ['i am bored', 'bored']])('%s → %s', (s, talk) => {
    const r = recognize(s, new Date()); expect(r.intent).toBe('smalltalk'); expect(r.entities.talk).toBe(talk)
  })
  it('does not hijack real requests', () => {
    expect(intent('remind me to call Sam tomorrow at 10 AM')).toBe('create_reminder')
    expect(intent('open sudoku')).toBe('start_game')
    expect(intent("let's play chess")).toBe('start_chess')
  })
})
