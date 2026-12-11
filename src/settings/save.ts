/** One way to save from Settings, so every page reports success and failure the same way. */
import { create } from 'zustand'
import { useApp } from '@/store/app'
import type { Settings } from '@/db/types'

export interface Saving { state: 'idle' | 'saving' | 'saved' | 'error'; message: string }
export const useSaving = create<Saving>(() => ({ state: 'idle', message: '' }))

let latest = 0
let hide: ReturnType<typeof setTimeout> | undefined

/** Runs a write and shows how it went. Returns false when it failed. */
export async function track(work: () => unknown, failed = 'That didn’t save. Your previous value is kept.'): Promise<boolean> {
  const mine = ++latest
  clearTimeout(hide)
  useSaving.setState({ state: 'saving', message: '' })
  try {
    await work()
    if (mine === latest) { useSaving.setState({ state: 'saved', message: 'Saved' }); hide = setTimeout(() => useSaving.setState({ state: 'idle', message: '' }), 1600) }
    return true
  } catch (e) {
    console.warn('[settings] write failed', e)
    useSaving.setState({ state: 'error', message: failed })
    return false
  }
}

export const saveSettings = (patch: Partial<Settings>) => track(() => useApp.getState().patchSettings(patch))
export const dismissSaving = () => useSaving.setState({ state: 'idle', message: '' })
