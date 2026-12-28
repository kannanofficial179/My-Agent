/** Saving, owning, exporting and deleting real records, and Bobo doing the same from a sentence. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createBackup } from '@/db/backup'
import { closeDb, getDb } from '@/db/db'
import { useAuth } from '@/lib/auth'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { handleMessage, setPreprocessor } from '@/agent/dialogue'
import { startAgent } from '@/agent/index'
import { setNavigator } from '@/agent/nav'
import { clearPendingFood } from '@/agent/actions/nutrition'
import { chat } from '@/agent/llm'
import { makeItem } from './calc'
import { catalogue, search } from './foods'
import { saveNutritionPrefs } from './prefs'
import { addBody, addEntry, bringDeviceRecords, changeEntry, deviceRecords, exportNutrition, favouriteOf, keepPhoto, loadNutrition, photo, removeEntry, removePhoto, saveProfile, toggleFavourite, useNutrition, wipeNutrition } from './store'
import { photoAiBlock } from './vision'

const as = (uid: string | null) => { useAuth.setState({ user: uid ? { uid, name: 'T', email: 't@example.com' } : null }); return loadNutrition(true) }
beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); window.location.hash = '#/'; useAuth.setState({ user: null }); clearPendingFood()
  await useApp.getState().reload(); await usePA.getState().load(); await loadNutrition(true)
})
const st = () => useNutrition.getState(), idli = async (qty = 2) => { const cat = await catalogue(); return makeItem(cat, search(cat, 'idli')[0], { qty, unit: 'piece' })! }

describe('the diary', () => {
  it('keeps an entry after a restart, once per press', async () => {
    const items = [await idli()], a = await addEntry({ items, method: 'search', key: 'k1', meal: 'breakfast' }), b = await addEntry({ items, method: 'search', key: 'k1' }); expect(b.already).toBe(true)
    await closeDb(); useNutrition.setState({ ready: false, logs: [] }); await loadNutrition(true); expect(st().logs).toHaveLength(1); expect(st().logs[0]).toMatchObject({ id: a.entry.id, meal: 'breakfast' }); expect(st().logs[0].tz).toBeTruthy()
  })
  it('edits, favourites and deletes', async () => {
    const { entry } = await addEntry({ items: [await idli()], method: 'search' }); await changeEntry(entry.id, { items: [await idli(4)] }); expect(st().logs[0].items[0].qty).toBe(4)
    await toggleFavourite(st().logs[0]); expect(favouriteOf(st().logs[0].items)).toBeTruthy(); await removeEntry(entry.id); expect(st().logs).toEqual([])
  })
  it('refuses impossible amounts', async () => { await expect(addEntry({ ml: 0, method: 'manual' })).rejects.toThrow(); await expect(addEntry({ items: [], method: 'manual' })).rejects.toThrow(); await expect(addBody({ weightKg: 900 })).rejects.toThrow(/weight/); expect(st().logs).toEqual([]) })
  it('deletes a photo without its meal, and a meal with its photo', async () => {
    const pic = () => keepPhoto(new Blob(['a']), new Blob(['b'])), one = await pic(), { entry } = await addEntry({ items: [await idli()], method: 'photo', photos: [one] })
    await removePhoto(one); expect(await photo(one)).toBeUndefined(); expect(st().logs[0].photos).toEqual([]); const two = await pic(); await changeEntry(entry.id, { photos: [two] }); await removeEntry(entry.id); expect(await photo(two)).toBeUndefined()
  })
})

describe('whose it is', () => {
  it('never shows one person’s diary to another', async () => {
    await as('ann'); await addEntry({ ml: 250, method: 'manual' }); const pic = await keepPhoto(new Blob(['a']), new Blob(['b'])); await as('ben'); expect(st().logs).toEqual([]); expect(await photo(pic)).toBeUndefined(); expect(await exportNutrition()).not.toContain('"ml"'); await wipeNutrition()
    await as('ann'); expect(st().logs).toHaveLength(1)
  })
  it('brings device records into an account only when asked', async () => { await addEntry({ ml: 250, method: 'manual' }); await as('ann'); expect(st().logs).toEqual([]); expect(await deviceRecords()).toBe(1); await bringDeviceRecords(); expect(st().logs).toHaveLength(1); expect(await deviceRecords()).toBe(0) })
  it('exports and deletes everything', async () => { await saveProfile({ conditions: ['asthma'] }); await addEntry({ ml: 250, method: 'manual' }); expect(JSON.parse(await exportNutrition()).records).toHaveLength(2); await wipeNutrition(); expect(await (await getDb()).count('nutrition')).toBe(0); expect(st().profile).toBeNull() })
  it('leaves photos out of a backup', async () => { await keepPhoto(new Blob(['PIXELS']), new Blob(['b'])); expect(await createBackup()).not.toContain('nutritionPhotos') })
})

describe('sending photos', () => {
  it('needs a service and consent', async () => {
    const p = await saveProfile({}); expect(photoAiBlock(p)?.reason).toBe('setup'); await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://ai.example.com/v1', agentOnlineModel: 'm' } as never)
    expect(photoAiBlock(p)?.reason).toBe('consent'); expect(photoAiBlock(await saveProfile({ photoAi: 1 }))).toBeNull()
  })
  it('puts the picture in the request, and only then', async () => {
    await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://ai.example.com/v1', agentOnlineModel: 'm' } as never)
    const f = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"foods":[]}' } }] }), { headers: { 'content-type': 'application/json' } }))
    await chat('s', 'what is this', f as never, { images: ['data:image/jpeg;base64,AAAA'] }); await chat('s', 'hello', f as never)
    if (f.mock.calls.length) { const b = f.mock.calls.map((c) => JSON.parse(((c as unknown[])[1] as RequestInit).body as string).messages.at(-1).content); expect(b[0]).toEqual([{ type: 'text', text: expect.stringContaining('what is this') }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } }]); expect(typeof b[1]).toBe('string') } else expect.fail('nothing was sent')
  })
})

describe('Bobo', () => {
  const say = async (t: string) => { const r = await handleMessage(t); return JSON.stringify(r) }
  beforeEach(async () => { setPreprocessor(null); setNavigator((to) => { window.location.hash = `#${to}` }); await startAgent() })
  it('logs a meal with real numbers', async () => { const r = await say('I had 2 idli and 1 cup sambar for breakfast'); expect(r).toMatch(/kcal/); expect(st().logs).toHaveLength(1); expect(st().logs[0]).toMatchObject({ meal: 'breakfast', method: 'bobo' }); expect(st().logs[0].items).toHaveLength(2) })
  it('asks for a missing amount and saves nothing until it is told', async () => { expect(await say('I ate curd rice')).toMatch(/how much/i); expect(st().logs).toEqual([]); await say('1 cup'); expect(st().logs[0].items[0]).toMatchObject({ qty: 1, unit: 'cup' }) })
  it('logs water and answers from the diary', async () => { await say('I drank 500 ml water'); expect(st().logs[0]).toMatchObject({ type: 'WATER', ml: 500 }); expect(await say('how much water did I drink today')).toMatch(/500/) })
  it('opens the page and answers in Tamil food words', async () => { await say('open nutrition'); expect(window.location.hash).toMatch(/nutrition/); expect(await say('how much protein in 2 idli')).toMatch(/protein/i) })
  it('does nothing when the module is off, and keeps the records', async () => { await addEntry({ ml: 250, method: 'manual' }); await saveNutritionPrefs({ enabled: false }); await say('I drank 500 ml water'); expect(st().logs).toHaveLength(1) })
  it('keeps what was eaten out of the activity history', async () => { await say('I ate 2 idli'); const db = await getDb(), all: string[] = []; for (const s of [...db.objectStoreNames].filter((n) => /action|activity|history|audit/i.test(n))) all.push(JSON.stringify(await db.getAll(s as never))); expect(all.join()).not.toMatch(/idli/i) })
  it.each(['motivate me', 'I had a meeting', 'I had a bad day', 'add milk to my shopping list', 'log out'])('leaves other talk alone: %s', async (t) => { await say(t); expect(st().logs).toEqual([]) })
})
