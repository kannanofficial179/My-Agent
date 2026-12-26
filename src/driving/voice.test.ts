import { expect, it } from 'vitest'
import { parseDrive } from './voice'
const go = (t: string, on = true) => { const r = parseDrive(t, on); return r && [r.action, ...Object.values(r.params)].join(' ') }
it('starts from anywhere, in three ways of speaking', () => { for (const t of ['Start driving mode', 'driving mode', 'Bobo, open car mode', 'driving mode podu', 'டிரைவிங் மோடு போடு', 'I’m driving']) expect(go(t, false), t).toBe('openDrivingMode') })
it('ends', () => { for (const t of ['exit driving mode', 'turn off driving mode', 'driving mode niruthu', 'exit', 'டிரைவிங் மோடு நிறுத்து']) expect(go(t), t).toBe('exitDrivingMode'); expect(go('exit', false)).toBeNull() })
it('speed and distance', () => { for (const t of ['What’s my speed?', 'how fast am I going', 'evlo speed', 'speed enna', 'வேகம் என்ன']) expect(go(t), t).toBe('getCurrentSpeed'); for (const t of ['show trip distance', 'How far have I driven?', 'evlo dhooram ponom', 'எவ்வளவு தூரம்']) expect(go(t), t).toBe('getTripDistance') })
it('look', () => { expect(go('switch to night mode')).toBe('setDrivingLook night'); expect(go('day mode')).toBe('setDrivingLook day'); expect(go('இரவு மோடு')).toBe('setDrivingLook night'); expect(go('night mode', false)).toBeNull() })
it('music during a journey', () => {
  const all: Record<string, string> = { 'play music': 'resumeMusic', 'paattu podu': 'resumeMusic', 'பாட்டு போடு': 'resumeMusic', 'pause': 'pauseMusic', 'paattu niruthu': 'pauseMusic', 'பாட்டு நிறுத்து': 'pauseMusic', 'next song': 'nextTrack', 'adutha paattu': 'nextTrack', 'அடுத்த பாட்டு': 'nextTrack', 'previous song': 'previousTrack', 'munnadi paattu': 'previousTrack', 'volume 40': 'setMusicVolume 40', 'volume up': 'setMusicVolume 15', 'sound kammi pannu': 'setMusicVolume -15', 'சத்தம் குறை': 'setMusicVolume -15', 'turn up the volume': 'setMusicVolume 15' }
  for (const [t, r] of Object.entries(all)) { expect(go(t), t).toBe(r); expect(go(t, false), t).toBeNull() }
})
it('leaves everything else alone', () => { for (const t of ['create a note about my driving test', 'internet speed', 'play vaathi coming', 'remind me at night', 'what is the speed of light', 'back pain tips', 'trip to ooty plan']) expect(go(t), t).toBeNull() })
