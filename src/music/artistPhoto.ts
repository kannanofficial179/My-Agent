import { useEffect, useState } from 'react'
import { useApp } from '@/store/app'

/**
 * A verified portrait of a singer or composer, from the Wikipedia article about that person (summary API, no key).
 * "Verified" means the article's own description says musician/singer/composer AND its title matches the name, so a namesake
 * is never shown. Only fetched while Web Fetch is on; cached on the device. No photo → initials, never a guess.
 */
export interface Photo { url: string; page: string; credit: string }
const KEY = 'gm-artist-photos'
const read = (): Record<string, Photo | null> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} } }
const mem = new Map<string, Promise<Photo | null>>()
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '')
const MUSICIAN = /\b(singer|playback|vocalist|composer|musician|music director|record producer|songwriter)\b/i

async function summary(title: string, signal?: AbortSignal) {
  const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`, { signal })
  if (!r.ok) return null
  return (await r.json()) as { type?: string; title?: string; description?: string; thumbnail?: { source: string }; originalimage?: { source: string }; content_urls?: { desktop?: { page?: string } } }
}
export function artistPhoto(name: string, signal?: AbortSignal): Promise<Photo | null> {
  const k = norm(name); const cached = read()
  if (k in cached) return Promise.resolve(cached[k])
  const have = mem.get(k); if (have) return have
  const p = (async () => {
    try {
      for (const t of [name, `${name} (singer)`, `${name} (composer)`, `${name} (musician)`]) {
        const s = await summary(t, signal)
        if (!s || s.type === 'disambiguation' || !s.thumbnail) continue
        // the article must be about this person: same name, and described as a musician
        const same = norm(s.title ?? '').startsWith(k) || k.startsWith(norm((s.title ?? '').replace(/\s*\(.*\)$/, '')))
        if (!same || !MUSICIAN.test(s.description ?? '')) continue
        const photo: Photo = { url: s.thumbnail.source, page: s.content_urls?.desktop?.page ?? '', credit: 'Photo via Wikipedia' }
        try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [k]: photo })) } catch { /* private mode */ }
        return photo
      }
      try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [k]: null })) } catch { /* private mode */ }
      return null
    } catch { mem.delete(k); return null }                                    // offline or aborted: try again next time
  })()
  mem.set(k, p); return p
}
export function useArtistPhoto(name: string): Photo | null {
  const on = useApp((s) => !!s.settings.agentAutoFetch)
  const [photo, setPhoto] = useState<Photo | null>(() => read()[norm(name)] ?? null)
  useEffect(() => {
    setPhoto(read()[norm(name)] ?? null)
    if (!on || !navigator.onLine) return
    const c = new AbortController(); void artistPhoto(name, c.signal).then((p) => { if (!c.signal.aborted) setPhoto(p) })
    return () => c.abort()
  }, [name, on])
  return photo
}
