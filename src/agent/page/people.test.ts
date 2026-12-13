import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '@/db/db'
import { usePeople } from '@/people/store'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { dropContextCache } from '../context'
import { forgetRecentPerson } from '../actions/people'
import { handleMessage, setPreprocessor } from '../dialogue'
import { setNavigator } from '../nav'
import { clearPage, publishPage } from './context'

const ask = (t: string) => handleMessage(t)
beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); clearPage(); sessionStorage.clear(); setPreprocessor(null); window.location.hash = '#/'
  usePeople.setState({ loaded: false, people: [], notes: [] }); forgetRecentPerson()
  await useApp.getState().reload(); await usePA.getState().load(); setNavigator((to) => { window.location.hash = `#${to}` }); await getDb()
})

describe('Bobo and people profiles', () => {
  it('creates a stored profile and then fills in what the user says about them', async () => {
    expect((await ask('Create a profile for Rahul')).ok).toBe(true)
    expect(usePeople.getState().people).toMatchObject([{ name: 'Rahul' }])
    await ask('Rahul prefers direct communication'); await ask('Rahul dislikes public criticism')
    expect(usePeople.getState().people[0]).toMatchObject({ communication: ['direct communication'], dislikes: ['public criticism'] })
    expect(await (await getDb()).getAll('personProfiles')).toHaveLength(1)
  })
  it('gives guidance from the saved profile, and "him" means the person just discussed', async () => {
    await ask('Create a profile for Rahul'); await ask('Rahul prefers direct communication'); await ask('Rahul dislikes public criticism')
    const r = await ask('How should I communicate with him?')
    expect(r.ok).toBe(true); expect(r.text).toMatch(/Rahul/); expect(r.text).toMatch(/privately/); expect(r.text).toMatch(/suggestions built only from what you saved/)
  })
  it('asks who is meant when there are two people and no context', async () => {
    await ask('Create a profile for Rahul'); await ask('Create a profile for Anu'); forgetRecentPerson()
    const r = await ask('how should I communicate with him'); expect(r.ok).toBe(false); expect(r.text).toMatch(/Who do you mean/)
  })
  it('uses the profile that is open, not a stale one', async () => {
    await ask('Create a profile for Rahul'); await ask('Create a profile for Anu')
    const [rahul, anu] = usePeople.getState().people
    publishPage('people', { entity: { type: 'person', id: anu.id, name: anu.name } })
    expect((await ask('how should I handle him')).text).toMatch(/Anu/)
    clearPage(); publishPage('people', { entity: { type: 'person', id: rahul.id, name: rahul.name } })
    expect((await ask('how should I handle him')).text).toMatch(/Rahul/)
  })
  it('prepares a difficult conversation from the saved profile', async () => {
    await ask('Create a profile for Rahul'); await ask('Rahul prefers direct communication')
    const r = await ask('Help me prepare for a difficult conversation with Rahul'); expect(r.text).toMatch(/difficult conversation/i); expect(r.text).toMatch(/direct/i)
  })
  it('declines to help manipulate someone', async () => {
    await ask('Create a profile for Rahul')
    const r = await ask('how can I manipulate him into agreeing'); expect(r.ok).toBe(false); expect(r.text).toMatch(/won’t help with manipulating/)
  })
  it('says so when there is no such profile', async () => {
    await ask('Create a profile for Rahul'); const r = await ask('how should I communicate with Priya'); expect(r.text).not.toMatch(/Rahul/)
  })
  it('deleting asks first and removes the profile and its notes', async () => {
    await ask('Create a profile for Rahul'); const p = usePeople.getState().people[0]; await usePeople.getState().addNote(p.id, 'reflection', 'ok')
    const r = await ask('delete the profile for Rahul'); expect(r.pendingConfirm).toBe(true); expect(usePeople.getState().people).toHaveLength(1)
    await ask('yes'); expect(usePeople.getState().people).toHaveLength(0); expect(await (await getDb()).getAll('personNotes')).toHaveLength(0)
  })
})
