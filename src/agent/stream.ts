/** Text the AI provider is sending right now. Kept apart from the messages, so a long conversation isn't redrawn for every word. */
import { create } from 'zustand'
export const useStream = create<{ text: string }>(() => ({ text: '' }))
let next: string | null = null; let queued = false
/** Shows the text so far, at most once per screen refresh. Null clears it. */
export function stream(text: string | null) {
  if (text === null) { next = null; useStream.setState({ text: '' }); return }
  next = text; if (queued) return
  queued = true
  const show = () => { queued = false; if (next !== null) useStream.setState({ text: next }) }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(show); else show()
}
