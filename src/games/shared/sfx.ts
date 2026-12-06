import { sfx } from '@/lib/sound'
import { useApp } from '@/store/app'

const on = () => useApp.getState().settings.gameSound
/** Game sound effects honour both the global sound switch and the game-sound preference. */
export const gameSfx = {
  tap: () => on() && sfx.move(),
  good: () => on() && sfx.correct(),
  bad: () => on() && sfx.wrong(),
  win: () => on() && sfx.win(),
  capture: () => on() && sfx.capture(),
}
