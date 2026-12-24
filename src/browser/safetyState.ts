/** The browser's safety state alone, free of other imports so anything may listen to it. The switches are in safety.ts. */
import { create } from 'zustand'

/** Enough to carry on a task Bobo asked a question about. Memory only: the answer may be personal. */
export interface LastTask { goal: string; done: string[]; at: number; question?: string }
interface State {
  /** stopped: until resumed. disabled: until switched on again. */ bobo: 'ready' | 'stopped' | 'disabled'
  analysisPaused: boolean
  /** Counts emergency stops, so everything that must halt can listen for one. */ stops: number
  loaded: boolean
  /** Sites the person let Bobo read during this visit. */ readable: string[]
  todo: string[]; last: LastTask | null
}
export const useSafety = create<State>(() => ({ bobo: 'ready', analysisPaused: false, stops: 0, loaded: false, readable: [], todo: [], last: null }))
