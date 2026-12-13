/** Bobo's capabilities for people profiles. Reads only what the user saved; never looks anyone up. */
import { z } from 'zod'
import { dateKey } from '@/pa/logic'
import { asText, guidance, HEDGE, isManipulative, summary, upcomingDates } from '@/people/logic'
import { usePeople } from '@/people/store'
import type { PersonProfile } from '@/people/types'
import { pageContext } from '../page/context'
import { defineAction, fail, ok, type ActionResult } from './types'

const P = () => usePeople.getState()
const ensure = async () => { if (!P().loaded) await P().load() }
const msg = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.')
const LISTS = ['communication', 'appreciates', 'dislikes', 'boundaries', 'interests', 'qualities', 'strengths'] as const

/** Who was just talked about, so “him” can mean them for a while. Cleared by time, and by any other person being named. */
let recent: { id: string; at: number } | null = null
export const rememberPerson = (id: string) => { recent = { id, at: Date.now() } }
export const forgetRecentPerson = () => { recent = null }

/** id → name → the one open on screen → the one just discussed → the only profile there is. Several candidates are never guessed between. */
export function pickPerson(p: { id?: string; query?: string }): { row: PersonProfile } | { error: ActionResult } {
  const people = P().people
  if (!people.length) return { error: fail('You haven’t saved any profiles yet. Want to create one?') }
  if (p.id) { const row = people.find((x) => x.id === p.id); return row ? { row } : { error: fail('I couldn’t find that profile.') } }
  if (p.query?.trim()) {
    const hits = P().find(p.query)
    if (!hits.length) return { error: fail(`I don’t have a profile for “${p.query}”. Want me to create one?`) }
    if (hits.length > 1) return { error: fail(`Which one do you mean: ${hits.slice(0, 5).map((h) => `${h.name} (${h.relationship})`).join(', ')}?`, { data: { ambiguous: hits.map((h) => h.id) } }) }
    return { row: hits[0] }
  }
  const on = pageContext().entity
  if (on?.type === 'person') { const row = people.find((x) => x.id === on.id); if (row) return { row } }
  if (recent && Date.now() - recent.at < 30 * 60_000) { const row = people.find((x) => x.id === recent!.id); if (row) return { row } }
  if (people.length === 1) return { row: people[0] }
  return { error: fail(`Who do you mean? ${people.slice(0, 6).map((x) => x.name).join(', ')}`) }
}

export const createPersonProfile = defineAction({
  name: 'createPersonProfile', group: 'people', risk: 'normal', description: 'Create a private profile about a person the user knows, from what the user says about them.',
  schema: z.object({ name: z.string().min(1).max(80), relationship: z.string().max(40).optional(), personality: z.string().max(1000).optional(), communication: z.array(z.string().max(200)).max(20).optional(), appreciates: z.array(z.string().max(200)).max(20).optional(), dislikes: z.array(z.string().max(200)).max(20).optional(), boundaries: z.array(z.string().max(200)).max(20).optional() }),
  async run(p) {
    await ensure()
    const same = P().people.find((x) => x.name.toLowerCase() === p.name.trim().toLowerCase())
    if (same) { rememberPerson(same.id); return ok(`You already have a profile for ${same.name}.`, { duplicate: true, data: { id: same.id }, card: { kind: 'person', title: same.name, link: '/progress?tab=people' } }) }
    try { const row = await P().add(p); rememberPerson(row.id); return ok(`Saved a private profile for ${row.name} (${row.relationship}). Tell me what you’ve noticed about how they like to communicate and I’ll add it.`, { data: { id: row.id }, card: { kind: 'person', title: row.name, lines: [row.relationship], link: '/progress?tab=people', tone: 'ok' } }) } catch (e) { return fail(msg(e)) }
  },
  verify: async (_p, r) => !!(await (await import('@/db/db')).getDb().then((d) => d.get('personProfiles', (r.data as { id: string }).id))),
})
export const updatePersonProfile = defineAction({
  name: 'updatePersonProfile', group: 'people', risk: 'normal', description: 'Update a profile: add or replace an item in a list (communication, appreciates, dislikes, boundaries, interests), or change personality, relationship or notes.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), field: z.enum([...LISTS, 'personality', 'relationship', 'notes', 'name']).optional(), value: z.string().min(1).max(500).optional(), mode: z.enum(['add', 'replace']).default('add') }),
  async run(p) {
    await ensure(); const t = pickPerson(p); if ('error' in t) return t.error
    if (!p.field || !p.value) return fail(`What should I change about ${t.row.name}?`)
    try {
      const row = (LISTS as readonly string[]).includes(p.field) ? await P().update(t.row.id, { [p.field]: p.mode === 'replace' ? [p.value] : [...(t.row[p.field as typeof LISTS[number]]), p.value] }) : await P().update(t.row.id, { [p.field]: p.value })
      rememberPerson(row.id)
      return ok(`Updated ${row.name}’s ${p.field}.`, { data: { id: row.id, field: p.field, value: p.value }, card: { kind: 'person', title: row.name, lines: [`${p.field}: ${p.value}`], link: '/progress?tab=people' } })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; field: string; value: string }; const row = P().people.find((x) => x.id === d.id) as unknown as Record<string, unknown> | undefined; const v = row?.[d.field]; return Array.isArray(v) ? v.includes(d.value) : v === d.value },
})
export const deletePersonProfile = defineAction({
  name: 'deletePersonProfile', group: 'people', risk: 'high', description: 'Permanently delete a person’s profile and all notes about them (asks first).',
  schema: z.object({ id: z.string().optional(), query: z.string().optional() }),
  confirmText: (p) => { const t = pickPerson(p); return 'row' in t ? `Delete ${t.row.name}’s profile and every note about them? This can’t be undone.` : 'Delete this profile?' },
  async run(p) { await ensure(); const t = pickPerson(p); if ('error' in t) return t.error; try { await P().remove(t.row.id); if (recent?.id === t.row.id) recent = null; return ok(`Deleted ${t.row.name}’s profile and its notes.`, { data: { id: t.row.id } }) } catch (e) { return fail(msg(e)) } },
  verify: (_p, r) => !P().people.some((x) => x.id === (r.data as { id: string }).id),
})
export const getPersonProfiles = defineAction({
  name: 'getPersonProfiles', group: 'people', risk: 'low', description: 'List saved profiles, or show one (what the user saved about them).',
  schema: z.object({ id: z.string().optional(), query: z.string().optional() }),
  async run(p) {
    await ensure()
    if (p.id || p.query) { const t = pickPerson(p); if ('error' in t) return t.error; rememberPerson(t.row.id); const dates = upcomingDates(t.row, dateKey(new Date()), 30)
      return ok(`${summary(t.row).join('. ')}.${dates.length ? ` Coming up: ${dates.map((d) => `${d.label} in ${d.inDays} days`).join(', ')}.` : ''} (This is what you saved, in your words.)`, { data: { id: t.row.id }, card: { kind: 'person', title: t.row.name, lines: summary(t.row).slice(1, 6), link: '/progress?tab=people' } }) }
    if (!P().people.length) return ok('You haven’t saved any people profiles yet.', { data: { people: [] } })
    return ok(`You have ${P().people.length} profile${P().people.length === 1 ? '' : 's'}: ${P().people.map((x) => `${x.name} (${x.relationship})`).join(', ')}.`, { data: { people: P().people.map((x) => x.id) }, card: { kind: 'person', title: 'People', lines: P().people.map((x) => `${x.name} · ${x.relationship}`), link: '/progress?tab=people' } })
  },
})
export const getCommunicationGuidance = defineAction({
  name: 'getCommunicationGuidance', group: 'people', risk: 'low', description: 'Practical, respectful communication suggestions for a person, built only from their saved profile. Declines requests to manipulate or control someone.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), topic: z.enum(['general', 'difficult', 'feedback', 'ask']).default('general'), request: z.string().max(500).optional() }),
  async run(p) {
    await ensure()
    if (p.request && isManipulative(p.request)) return fail('I won’t help with manipulating or pressuring someone. I can help you say what you need honestly and respectfully instead, and make it easy for them to answer freely. Want to try that?')
    const t = pickPerson(p); if ('error' in t) return t.error; rememberPerson(t.row.id)
    const secs = guidance(t.row, p.topic)
    return ok(`Here are some ideas for talking with ${t.row.name}, based on what you saved:\n\n${asText(secs)}\n\n${HEDGE}`, { data: { id: t.row.id, topic: p.topic }, card: { kind: 'person', title: `Talking with ${t.row.name}`, lines: secs.flatMap((s) => s.items).slice(0, 6), link: '/progress?tab=people' } })
  },
})
export const PEOPLE_ACTIONS = [createPersonProfile, updatePersonProfile, deletePersonProfile, getPersonProfiles, getCommunicationGuidance]
