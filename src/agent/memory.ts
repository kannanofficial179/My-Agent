/**
 * Personal memory: what the assistant knows about you (preferences, routines, facts). It is stored on this device,
 * you can see, edit and delete every item, and it is kept apart from reminders (a reminder fires at a time; a memory is just known).
 */
import { getDb } from '@/db/db'
import type { Memory } from '@/db/types'
import { newId } from '@/lib/game'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { getContextRow, putContextRow } from './storage'
import type { Lang } from './nlp/thanglish'

const owner = () => useAuth.getState().user?.uid
const visible = (m: Memory) => !m.owner || m.owner === owner()
export async function listMemories(): Promise<Memory[]> {
  const db = await getDb(); const all = await db.getAll('memories'); const now = Date.now()
  for (const m of all) if (m.expiresAt && m.expiresAt < now) await db.delete('memories', m.id)
  return all.filter((m) => (!m.expiresAt || m.expiresAt >= now) && visible(m)).sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Saves a memory. The same kind + key replaces the old value instead of piling up duplicates. */
export async function putMemory(m: { kind: Memory['kind']; key: string; value: string; source: Memory['source'] } & Pick<Memory, 'statement' | 'expiresAt' | 'previous'>): Promise<Memory> {
  const db = await getDb(); const key = m.key.trim().slice(0, 80); const value = m.value.trim().slice(0, 400)
  const same = (await db.getAll('memories')).find((x) => visible(x) && x.key.toLowerCase() === key.toLowerCase())
  const now = Date.now()
  const previous = m.previous ?? (same && same.value.toLowerCase() !== value.toLowerCase() ? [{ value: same.value, at: same.updatedAt }, ...(same.previous ?? [])].slice(0, 5) : same?.previous)
  const extra = { ...(previous ? { previous } : {}), ...(m.statement ? { statement: m.statement.slice(0, 200) } : {}), ...(m.expiresAt ? { expiresAt: m.expiresAt } : {}) }
  const row: Memory = same ? { ...same, ...extra, kind: m.kind, value, source: m.source, updatedAt: now } : { id: newId(), kind: m.kind, key, value, source: m.source, createdAt: now, updatedAt: now, ...(owner() ? { owner: owner() } : {}), ...extra }
  await db.put('memories', row); return row
}
export const updateMemory = async (id: string, patch: Partial<Pick<Memory, 'key' | 'value'>>) => { const db = await getDb(); const cur = await db.get('memories', id); if (!cur) return null; const row = { ...cur, ...patch, source: 'you' as const, updatedAt: Date.now() }; await db.put('memories', row); return row }
export const getMemory = async (id: string) => (await getDb()).get('memories', id)

const BLOCKED = 'blockedMemory'
/** Deleting something that was learned automatically also stops it from being learned again. */
export async function deleteMemory(id: string) {
  const db = await getDb(); const cur = await db.get('memories', id); if (!cur) return false
  if (cur.source === 'learned') { const b = (await getContextRow<string[]>(BLOCKED)) ?? []; await putContextRow(BLOCKED, [...new Set([...b, cur.key.toLowerCase()])]) }
  await db.delete('memories', id); return true
}
export async function findMemories(query: string): Promise<Memory[]> {
  const q = query.toLowerCase().trim(); if (!q) return []
  return (await listMemories()).filter((m) => `${m.key} ${m.value}`.toLowerCase().includes(q))
}

/** Remembers the language someone writes in, once, so it can be reviewed or removed in Memory. */
export async function learnLanguage(lang: Lang) {
  if (lang === 'en' || !useApp.getState().settings.learnPrefs) return
  const key = 'Preferred language'
  if (((await getContextRow<string[]>(BLOCKED)) ?? []).includes(key.toLowerCase())) return
  const db = await getDb(); if ((await db.getAllFromIndex('memories', 'byKind', 'preference')).some((m) => m.key === key)) return
  await putMemory({ kind: 'preference', key, value: lang === 'ta' ? 'Tamil' : 'Thanglish (Tamil in English letters)', source: 'learned' })
}
export async function rememberedLang(): Promise<Lang | undefined> {
  const m = (await listMemories()).find((x) => x.key === 'Preferred language'); if (!m) return undefined
  return /tamil$/i.test(m.value) ? 'ta' : /thanglish/i.test(m.value) ? 'thanglish' : undefined
}
