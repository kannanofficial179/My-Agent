import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, dumpAll, getDb, wipeAll } from '@/db/db'
import { checkInDue, guidance, isManipulative, upcomingDates } from './logic'
import { usePeople } from './store'
import type { PersonProfile } from './types'

const base: PersonProfile = { id: 'p', schema: 1, name: 'Rahul', relationship: 'Colleague', personality: 'Quiet', qualities: [], strengths: [], interests: [], communication: [], appreciates: [], dislikes: [], boundaries: [], patterns: [], notes: '', dates: [], createdAt: 1, updatedAt: 1 }
const flat = (p: PersonProfile, t?: 'difficult') => guidance(p, t).flatMap((s) => s.items).join('\n')

describe('guidance', () => {
  it('turns the user’s own description into suggestions', () => {
    const g = flat({ ...base, personality: 'Quiet, prefers direct communication', dislikes: ['public criticism'], appreciates: ['advance notice'] })
    expect(g).toMatch(/clearly and early/); expect(g).toMatch(/pauses|time for a reply/); expect(g).toMatch(/privately/); expect(g).toMatch(/advance notice/)
  })
  it('says there is not enough saved instead of inventing traits', () => {
    const g = guidance({ ...base, personality: '' }); expect(g).toHaveLength(1); expect(g[0].title).toMatch(/Not enough/)
  })
  it('adds a conversation approach that asks for their view', () => { expect(flat(base, 'difficult')).toMatch(/can’t know their reasons/) })
  it('never states what they think or labels them', () => {
    const g = flat({ ...base, personality: 'Quiet', dislikes: ['loud meetings'], patterns: [{ text: 'goes silent when stressed', kind: 'observed', at: 1 }] })
    expect(g).not.toMatch(/\b(narcissis|disorder|diagnos|depress|manipulat|he thinks|she thinks|they think)\w*/i)
  })
  it('recognises requests to manipulate', () => { expect(isManipulative('how can I manipulate him into agreeing')).toBe(true); expect(isManipulative('how should I talk to him')).toBe(false) })
})
describe('dates and check-ins', () => {
  it('finds a birthday coming up and rolls over the year', () => {
    const p = { ...base, dates: [{ label: 'Birthday', date: '1990-01-03' }, { label: 'Far', date: '1990-06-01' }] }
    expect(upcomingDates(p, '2026-12-25')).toEqual([{ label: 'Birthday', date: '1990-01-03', inDays: 9 }])
  })
  it('check-in is due only after the chosen gap', () => {
    const p = { ...base, checkInDays: 7, createdAt: 0 }; expect(checkInDue(p, 1000, 1000 + 6 * 86400000)).toBe(false); expect(checkInDue(p, 1000, 1000 + 8 * 86400000)).toBe(true); expect(checkInDue({ ...p, checkInDays: undefined }, 0, 1e12)).toBe(false)
  })
})
describe('stored profiles', () => {
  beforeEach(async () => { await closeDb(); await getDb(); await wipeAll(); usePeople.setState({ loaded: false, people: [], notes: [] }) })
  it('saves, edits and survives a reload', async () => {
    const p = await usePeople.getState().add({ name: ' Rahul ', relationship: 'Mentor', communication: ['direct', ' '] })
    await usePeople.getState().update(p.id, { personality: 'Calm' }); usePeople.setState({ people: [] }); await closeDb(); await usePeople.getState().load()
    expect(usePeople.getState().people).toMatchObject([{ name: 'Rahul', relationship: 'Mentor', personality: 'Calm', communication: ['direct'] }])
  })
  it('rejects empty names and duplicates', async () => {
    await expect(usePeople.getState().add({ name: ' ' })).rejects.toThrow(/name/)
    await usePeople.getState().add({ name: 'Anu' }); await expect(usePeople.getState().add({ name: 'anu' })).rejects.toThrow(/already/)
  })
  it('deleting a profile deletes its notes too, and nothing is left behind', async () => {
    const p = await usePeople.getState().add({ name: 'Anu' }); await usePeople.getState().addNote(p.id, 'reflection', 'Went well')
    await usePeople.getState().remove(p.id); const db = await getDb()
    expect(await db.getAll('personProfiles')).toEqual([]); expect(await db.getAll('personNotes')).toEqual([])
  })
  it('renaming updates the name kept on its notes', async () => {
    const p = await usePeople.getState().add({ name: 'Anu' }); await usePeople.getState().addNote(p.id, 'interaction', 'Lunch'); await usePeople.getState().update(p.id, { name: 'Anuradha' })
    expect((await (await getDb()).getAll('personNotes'))[0].personName).toBe('Anuradha')
  })
  it('is kept out of the cloud copy but is in a backup you export', async () => {
    await usePeople.getState().add({ name: 'Anu' })
    expect(Object.keys(await dumpAll({ cloud: true }))).not.toContain('personProfiles'); expect((await dumpAll()).personProfiles).toHaveLength(1)
  })
})

describe('photo', () => {
  beforeEach(async () => { await closeDb(); await getDb(); await wipeAll(); usePeople.setState({ loaded: false, people: [], notes: [] }) })
  it('saves a photo with the profile, can remove it, and ignores anything that is not an image', async () => {
    const p = await usePeople.getState().add({ name: 'Anu', photo: 'data:image/jpeg;base64,AAAA' })
    expect((await (await getDb()).get('personProfiles', p.id))?.photo).toBe('data:image/jpeg;base64,AAAA')
    await usePeople.getState().update(p.id, { photo: undefined }); expect((await (await getDb()).get('personProfiles', p.id))?.photo).toBeUndefined()
    const q = await usePeople.getState().add({ name: 'Bo', photo: 'https://example.com/x.png' }); expect(q.photo).toBeUndefined()
  })
})
