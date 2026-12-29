import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { useVideo } from './player'

/**
 * The video player is mounted once, in the app shell, so changing page never destroys it. `top` is the place just above it,
 * where a playlist page puts its way back. `watching`: the full size player is on screen and stands in for the Streaming page,
 * as a watch page does. `searching`: the Streaming header is a search field.
 */
export const useStage = create<{ top: HTMLElement | null; watching: boolean; searching: boolean; ask: number }>(() => ({ top: null, watching: false, searching: false, ask: 0 }))
/** Turns the header into the search field and puts the cursor in it (`ask` counts the presses). */
export const openSearch = () => useStage.setState((s) => ({ searching: true, ask: s.ask + 1 }))
/** Where the page was scrolled to when a video was tapped. Read at the tap: once the player is in the page, the browser has moved the scroll to make up for it. */
export const page = { y: 0 }
export const setStageTop = (top: HTMLElement | null) => useStage.setState({ top })

export function AboveVideo({ children }: { children: ReactNode }) {
  const top = useStage((s) => s.top); const watching = useVideo((s) => !!s.video)
  return top && watching ? createPortal(children, top) : <>{children}</>
}
