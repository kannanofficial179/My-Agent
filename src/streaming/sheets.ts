/** Which sheet is open over a Streaming page: the ⋯ menu, a video's details, or where to save it. `last` is the video they were about, for "this video". */
import { create } from 'zustand'
const none = { menu: null, details: null, save: null }
export const useSheets = create<{ menu: string | null; details: string | null; save: string | null; last: string | null }>(() => ({ ...none, last: null }))
export const openSheet = (what: 'menu' | 'details' | 'save', id: string) => useSheets.setState({ ...none, [what]: id, last: id })
export const closeSheets = () => useSheets.setState(none)
export const leaveSheets = () => useSheets.setState({ ...none, last: null })
/** The video a sheet is, or was last, about. */
export const sheetVideo = () => { const s = useSheets.getState(); return s.save ?? s.details ?? s.menu ?? s.last }
