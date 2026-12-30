import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sectionSaid, VoiceSearch } from './VoiceSearch'
import { useVideo } from './player'

type R = { lang: string; onresult: (e: unknown) => void; onend: () => void; onerror: (e: { error: string }) => void; start: () => void; stop: () => void }
let mics: R[] = []
beforeEach(() => { mics = []; vi.stubGlobal('SpeechRecognition', function (this: R) { mics.push(this); this.start = vi.fn(); this.stop = vi.fn() }) })
afterEach(() => { vi.unstubAllGlobals(); useVideo.setState({ status: 'idle' }) })
const hear = (text: string, isFinal: boolean) => act(() => mics.at(-1)!.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] }))

it('tells a request for a section from a search', () => {
  expect(sectionSaid('Show my watch history')).toBe('history'); expect(sectionSaid('open saved videos')).toBe('library'); expect(sectionSaid('my playlists')).toBe('playlists')
  for (const t of ['history of tamil cinema', 'world war history', 'show me the history of the chola empire', 'download songs']) expect(sectionSaid(t)).toBeNull()
})

it('shows the words as they are heard and searches once, with the finished ones', () => {
  const onText = vi.fn(); render(<VoiceSearch onText={onText} onClose={() => {}} />)
  expect(screen.getByRole('status').textContent).toBe('Listening…')
  hear('ilaiyaraaja', false); expect(screen.getByRole('status').textContent).toBe('ilaiyaraaja'); expect(onText).not.toHaveBeenCalled()
  hear('ilaiyaraaja songs', true); act(() => mics[0].onend())
  expect(onText.mock.calls).toEqual([['ilaiyaraaja songs']])
})

it('uses what it heard when the browser ends without a final answer', () => {
  const onText = vi.fn(); render(<VoiceSearch onText={onText} onClose={() => {}} />)
  hear('cricket', false); act(() => mics[0].onend()); expect(onText).toHaveBeenCalledWith('cricket')
})

it('says what went wrong and can try again', () => {
  const onText = vi.fn(); render(<VoiceSearch onText={onText} onClose={() => {}} />)
  act(() => { mics[0].onerror({ error: 'not-allowed' }); mics[0].onend() })
  expect(screen.getByRole('status').textContent).toContain('permission was denied')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' })); expect(mics).toHaveLength(2); expect(screen.getByRole('status').textContent).toBe('Listening…')
  hear('comedy', true); expect(onText).toHaveBeenCalledWith('comedy')
})

it('lets go of the microphone when closed, and hands over nothing', () => {
  const onText = vi.fn(); const { unmount } = render(<VoiceSearch onText={onText} onClose={() => {}} />)
  unmount(); expect(mics[0].stop).toHaveBeenCalled(); mics[0].onend(); expect(onText).not.toHaveBeenCalled()
})
