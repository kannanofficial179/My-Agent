import { create } from 'zustand'
import { getDb } from '@/db/db'
import { newId } from '@/lib/game'
import { dateKey } from '@/pa/logic'
import type { PersonNote, PersonProfile } from './types'

export class PeopleError extends Error {}
function need(c: unknown, m: string): asserts c { if (!c) throw new PeopleError(m) }
const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 40) : [])
const upsert = <T extends { id: string }>(l: T[], r: T) => (l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...l, r])
export type PersonDraft = Partial<Omit<PersonProfile, 'id' | 'schema' | 'createdAt' | 'updatedAt'>> & { name: string }

interface S {
  loaded: boolean; people: PersonProfile[]; notes: PersonNote[]
  load: () => Promise<void>
  add: (d: PersonDraft) => Promise<PersonProfile>
  update: (id: string, patch: Partial<PersonProfile>) => Promise<PersonProfile>
  /** Removes the profile and every note about them. */
  remove: (id: string) => Promise<void>
  addNote: (personId: string, kind: PersonNote['kind'], text: string, date?: string) => Promise<PersonNote>
  removeNote: (id: string) => Promise<void>
  /** Case-insensitive name matches (exact first, then starts-with, then contains). */
  find: (q: string) => PersonProfile[]
}
export const usePeople = create<S>((set, get) => ({
  loaded: false, people: [], notes: [],
  async load() { const db = await getDb(); const [people, notes] = await Promise.all([db.getAll('personProfiles'), db.getAll('personNotes')]); set({ people, notes, loaded: true }) },
  async add(d) {
    const name = d.name.trim(); need(name, 'A profile needs a name or nickname.')
    need(!get().people.some((p) => p.name.toLowerCase() === name.toLowerCase() && p.relationship === (d.relationship ?? 'Friend')), `You already have a profile for ${name}.`)
    const now = Date.now()
    const row: PersonProfile = { id: newId(), schema: 1, name, photo: d.photo?.startsWith('data:image/') ? d.photo : undefined, relationship: d.relationship?.trim() || 'Friend', personality: d.personality?.trim() ?? '', qualities: list(d.qualities), strengths: list(d.strengths), interests: list(d.interests), communication: list(d.communication), appreciates: list(d.appreciates), dislikes: list(d.dislikes), boundaries: list(d.boundaries), patterns: (d.patterns ?? []).filter((x) => x.text.trim()), notes: d.notes?.trim() ?? '', dates: (d.dates ?? []).filter((x) => x.label.trim() && /^\d{4}-\d{2}-\d{2}$/.test(x.date)), checkInDays: d.checkInDays && d.checkInDays > 0 ? Math.round(d.checkInDays) : undefined, createdAt: now, updatedAt: now }
    const db = await getDb(); await db.put('personProfiles', row); need(await db.get('personProfiles', row.id), 'The profile could not be saved.')
    set({ people: upsert(get().people, row) }); return row
  },
  async update(id, patch) {
    const cur = get().people.find((p) => p.id === id); need(cur, 'That profile no longer exists.')
    const next: PersonProfile = { ...cur, ...patch, id, schema: cur.schema, createdAt: cur.createdAt, updatedAt: Date.now() }
    need(next.name.trim(), 'A profile needs a name or nickname.'); next.name = next.name.trim()
    if (next.photo && !next.photo.startsWith('data:image/')) next.photo = undefined
    for (const k of ['qualities', 'strengths', 'interests', 'communication', 'appreciates', 'dislikes', 'boundaries'] as const) next[k] = list(next[k])
    const db = await getDb(); await db.put('personProfiles', next); need((await db.get('personProfiles', id))?.updatedAt === next.updatedAt, 'The change could not be saved.')
    if (next.name !== cur.name) for (const n of get().notes.filter((x) => x.personId === id)) await db.put('personNotes', { ...n, personName: next.name })
    set({ people: upsert(get().people, next), notes: get().notes.map((n) => (n.personId === id ? { ...n, personName: next.name } : n)) }); return next
  },
  async remove(id) {
    const db = await getDb(); const tx = db.transaction(['personProfiles', 'personNotes'], 'readwrite')
    for (const n of get().notes.filter((x) => x.personId === id)) await tx.objectStore('personNotes').delete(n.id)
    await tx.objectStore('personProfiles').delete(id); await tx.done
    need(!(await db.get('personProfiles', id)), 'The profile could not be deleted.')
    set({ people: get().people.filter((p) => p.id !== id), notes: get().notes.filter((n) => n.personId !== id) })
  },
  async addNote(personId, kind, text, date) {
    const p = get().people.find((x) => x.id === personId); need(p, 'That profile no longer exists.'); need(text.trim(), 'Write something first.')
    const row: PersonNote = { id: newId(), personId, personName: p.name, kind, text: text.trim().slice(0, 4000), date: date ?? dateKey(new Date()), at: Date.now() }
    const db = await getDb(); await db.put('personNotes', row); need(await db.get('personNotes', row.id), 'The note could not be saved.')
    set({ notes: [...get().notes, row] }); return row
  },
  async removeNote(id) { await (await getDb()).delete('personNotes', id); set({ notes: get().notes.filter((n) => n.id !== id) }) },
  find(q) {
    const n = q.trim().toLowerCase(); if (!n) return []
    const ps = get().people; const exact = ps.filter((p) => p.name.toLowerCase() === n); if (exact.length) return exact
    const starts = ps.filter((p) => p.name.toLowerCase().startsWith(n)); if (starts.length) return starts
    return ps.filter((p) => p.name.toLowerCase().includes(n))
  },
}))
