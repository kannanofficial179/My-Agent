import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { useVideo } from './player'

/**
 * The video player is mounted once, in the app shell, so changing page never destroys it. `top` is the place just above it,
 * where a Streaming page puts its header; `related` says whether that page wants related videos under the player.
 */
export const useStage = create<{ top: HTMLElement | null; related: boolean }>(() => ({ top: null, related: false }))
export const setStageTop = (top: HTMLElement | null) => useStage.setState({ top })

export function AboveVideo({ children }: { children: ReactNode }) {
  const top = useStage((s) => s.top); const watching = useVideo((s) => !!s.video)
  return top && watching ? createPortal(children, top) : <>{children}</>
}
