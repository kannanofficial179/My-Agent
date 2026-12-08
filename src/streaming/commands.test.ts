import { describe, expect, it } from 'vitest'
import { parseStreaming } from './commands'

describe('video requests', () => {
  it.each([
    ['open streaming', 'openStreaming'], ['Bobo, play my last watched video', 'playLastWatchedVideo'], ['continue watching my movie', 'continueWatching'], ['open my serials', 'openStreaming'],
    ['play the next episode', 'playNextEpisode'], ['show my movie playlist', 'openStreaming'], ['add this video to my movies', 'addVideoToCollection'], ['pause the video', 'pauseStreamingVideo'],
    ['continue from where I stopped', 'resumeStreamingVideo'], ['how much of this movie have I watched?', 'getVideoProgress'], ['play the second one', 'playStreamingVideo'], ['en serial kaatu', 'openStreaming'], ['அடுத்த எபிசோட்', 'playNextEpisode'],
  ])('%s → %s', (text, action) => { expect(parseStreaming(text)?.action).toBe(action) })
  it.each(['play Paiya movie song', 'play music', 'pause', 'remind me to watch a movie tonight', 'open my tasks', 'play some melody songs', 'add this song to my favourites'])('leaves “%s” alone', (text) => { expect(parseStreaming(text)).toBeNull() })
})
