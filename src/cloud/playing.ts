/** What the cloud video player is really doing, for Bobo. Set only from the video element's own events. */
import { create } from 'zustand'
export const useCloudVideo = create<{ id: string | null; state: 'loading' | 'playing' | 'paused' | 'error'; error: string }>(() => ({ id: null, state: 'loading', error: '' }))
