import { create } from 'zustand'
import { randomId } from './codec'
import type { IceConfig } from './rtc'
import { DEFAULT_ICE } from './rtc'

/** Device-only sharing settings. Never synced to the cloud and never included in a backup. */
export type Visibility = 'everyone' | 'approved' | 'hidden'
export interface KnownDevice { did: string; name: string; at: number }
export interface ShareSettings {
  enabled: boolean; deviceId: string; deviceName: string; visibility: Visibility; allowIncoming: boolean; autoAcceptTrusted: boolean
  trusted: KnownDevice[]; blocked: KnownDevice[]; maxMB: number; inviteMinutes: number; ice: IceConfig
}
const KEY = 'gm-share-settings'
const defaultName = () => { const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''; return /iPhone/.test(ua) ? 'My iPhone' : /iPad/.test(ua) ? 'My iPad' : /Android/.test(ua) ? 'My Android phone' : /Mac/.test(ua) ? 'My Mac' : /Windows/.test(ua) ? 'My PC' : 'My device' }
const withTag = (n: string) => `${n} · ${Math.random().toString(36).slice(2, 5).toUpperCase()}`
function load(): ShareSettings {
  const base: ShareSettings = { enabled: true, deviceId: randomId(12), deviceName: withTag(defaultName()), visibility: 'approved', allowIncoming: true, autoAcceptTrusted: false, trusted: [], blocked: [], maxMB: 100, inviteMinutes: 5, ice: DEFAULT_ICE }
  try { const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ShareSettings> | null; if (raw) return { ...base, ...raw, ice: { ...DEFAULT_ICE, ...raw.ice } } } catch { /* start fresh */ }
  try { localStorage.setItem(KEY, JSON.stringify(base)) } catch { /* private mode */ }
  return base
}
export const useShareSettings = create<ShareSettings>(() => load())
export function patchShare(p: Partial<ShareSettings>) {
  useShareSettings.setState(p)
  const { ...s } = useShareSettings.getState()
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode */ }
}
export const isBlocked = (did: string) => useShareSettings.getState().blocked.some((d) => d.did === did)
export const isTrusted = (did: string) => useShareSettings.getState().trusted.some((d) => d.did === did)
export const trust = (d: { did: string; name: string }) => { const s = useShareSettings.getState(); if (!isTrusted(d.did)) patchShare({ trusted: [...s.trusted, { ...d, at: Date.now() }], blocked: s.blocked.filter((b) => b.did !== d.did) }) }
export const block = (d: { did: string; name: string }) => { const s = useShareSettings.getState(); patchShare({ blocked: isBlocked(d.did) ? s.blocked : [...s.blocked, { ...d, at: Date.now() }], trusted: s.trusted.filter((t) => t.did !== d.did) }) }
export const unblock = (did: string) => patchShare({ blocked: useShareSettings.getState().blocked.filter((d) => d.did !== did) })
export const forgetTrusted = (did: string) => patchShare({ trusted: useShareSettings.getState().trusted.filter((d) => d.did !== did) })

/** Whether this device will take a request from `peer` at all, before any question is asked. */
export function mayReceiveFrom(peer: { did: string }, approvedNow = false): { ok: true } | { ok: false; reason: string } {
  const s = useShareSettings.getState()
  if (!s.enabled) return { ok: false, reason: 'Sharing is switched off on this device.' }
  if (!s.allowIncoming) return { ok: false, reason: 'This device is not accepting requests.' }
  if (s.visibility === 'hidden') return { ok: false, reason: 'This device is hidden.' }
  if (isBlocked(peer.did)) return { ok: false, reason: 'This device is blocked.' }
  if (s.visibility === 'approved' && !isTrusted(peer.did) && !approvedNow) return { ok: false, reason: 'This device only accepts shares from approved devices.' }
  return { ok: true }
}

/** What this device looks like in the pairing scene. Touch screens that are small count as phones (tablets included). */
export function deviceKind(): 'phone' | 'laptop' {
  try { const ua = navigator.userAgent; if (/Android|iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'phone'; return window.matchMedia('(pointer:coarse)').matches && window.innerWidth < 820 ? 'phone' : 'laptop' } catch { return 'laptop' }
}
