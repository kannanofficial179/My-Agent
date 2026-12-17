import { gameSfx } from '../shared/sfx'

let muted = false
export const setMuted = (m: boolean) => { muted = m }
/** Subtle effects through the app's existing sound engine. They obey the NeuroQuest mute switch and the global game-sound setting. */
export const snd = {
  tap: () => { if (!muted) gameSfx.tap() },
  good: () => { if (!muted) gameSfx.good() },
  bad: () => { if (!muted) gameSfx.bad() },
  win: () => { if (!muted) gameSfx.win() },
}
