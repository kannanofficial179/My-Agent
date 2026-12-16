import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { actionStatus, atStep, beginTurn, cancelActivity, during, intentStatus, useActivity } from './activity'
import { ACTIONS } from './actions/registry'
import { runAction } from './pipeline'
import { webSearch } from './online'
import { orbStateFor } from './ui/BoboOrb'
import { useApp } from '@/store/app'

const text = () => useActivity.getState().text
afterEach(() => { cancelActivity(); delete ACTIONS.probeAction })

describe('before anything has run', () => {
  it.each([
    ['why is my api failing', 'Analysing your question…'],
    ['every morning show my tasks', 'Understanding your workflow…'],
    ['where is the theme option here', 'Checking this screen…'],
    ['is gmail connected', 'Checking connection status…'],
    ['try again', 'Resolving your follow-up request…'],
    ['play harris jayaraj songs', 'Understanding your request…'],
  ])('%s', (q, want) => expect(intentStatus(q)).toBe(want))

  it('never claims to search, fetch or save from the wording alone', () => {
    for (const q of ['search my notes', 'check my gmail', 'find videos about chess', 'save this note', 'send a mail', 'search the web for rain'])
      expect(intentStatus(q)).not.toMatch(/search|retriev|sav|send|connect(ed|ing)/i)
  })
})

describe('during real work', () => {
  it('shows the action while it runs, then the verification, then nothing', async () => {
    const seen: (string | null)[] = []
    ACTIONS.probeAction = { name: 'probeAction', group: 'application', description: 'probe', risk: 'low', schema: z.object({}), run: async () => { seen.push(text()); return { ok: true, message: 'ok' } }, verify: () => { seen.push(text()); return true } }
    const done = beginTurn('do the probe')
    await runAction('probeAction', {})
    expect(seen).toEqual(['Working on your request…', 'Checking whether the action succeeded…'])
    done()
    expect(text()).toBeNull()
  })

  it('is cleared when the action throws', async () => {
    ACTIONS.probeAction = { name: 'probeAction', group: 'application', description: 'probe', risk: 'low', schema: z.object({}), run: async () => { throw new Error('boom') } }
    const done = beginTurn('do the probe')
    expect((await runAction('probeAction', {})).status).toBe('failed')
    expect(text()).toBe('Understanding your request…')
    done()
    expect(text()).toBeNull()
  })

  it('a confirmation-gated action shows nothing as running', async () => {
    const run = vi.fn(async () => ({ ok: true, message: 'ok' }))
    ACTIONS.probeAction = { name: 'probeAction', group: 'application', description: 'probe', risk: 'high', schema: z.object({}), run }
    beginTurn('delete it')
    const seen: (string | null)[] = []; const off = useActivity.subscribe((s) => seen.push(s.text))
    expect((await runAction('probeAction', {})).status).toBe('needs_confirmation')
    off()
    expect(seen).toEqual([]); expect(run).not.toHaveBeenCalled()
  })

  it('a background automation does not speak for the chat', async () => {
    let inside: string | null = 'unset'
    ACTIONS.probeAction = { name: 'probeAction', group: 'application', description: 'probe', risk: 'low', schema: z.object({}), run: async () => { inside = text(); return { ok: true, message: 'ok' } } }
    beginTurn('hello')
    await runAction('probeAction', {}, { source: 'workflow' })
    expect(inside).toBe('Understanding your request…')
  })

  it('shows nothing when no message is being handled', async () => {
    await during('Retrieving your emails…', async () => { expect(text()).toBeNull() })
  })

  it('a finished old request cannot clear or overwrite a newer one', async () => {
    const first = beginTurn('one')
    let release!: () => void
    const slow = during('Searching your inbox…', () => new Promise<void>((r) => { release = r }))
    cancelActivity(); beginTurn('why is it slow')
    release(); await slow; first()
    expect(text()).toBe('Analysing your question…')
  })

  it('counts the steps of a message with several commands', () => {
    beginTurn('a and then b'); atStep(2, 3)
    expect(useActivity.getState().step).toEqual({ n: 2, of: 3 })
  })
})

describe('web search', () => {
  it('says searching only while the request is out', async () => {
    await useApp.getState().patchSettings({ agentWebSearch: true })
    beginTurn('explain octopuses')
    const seen: (string | null)[] = []
    const f = (async (url: string) => { seen.push(text()); return { json: async () => (String(url).includes('opensearch') ? ['q', ['Octopus']] : { extract: 'A mollusc.' }) } }) as unknown as typeof fetch
    expect((await webSearch('octopus', f)).ok).toBe(true)
    expect(seen).toEqual(['Searching Wikipedia…', 'Retrieving the best match…'])
  })
  it('never says it when web search is switched off', async () => {
    await useApp.getState().patchSettings({ agentWebSearch: false })
    beginTurn('explain octopuses')
    const seen: (string | null)[] = []; const off = useActivity.subscribe((s) => seen.push(s.text))
    await webSearch('octopus'); off()
    expect(seen).toEqual([])
  })
})

it('plugin reads name what is being fetched', () => {
  expect(actionStatus('readPlugin', { plugin: 'gmail' })).toBe('Retrieving your emails…')
  expect(actionStatus('readPlugin', { plugin: 'github' })).toBe('Retrieving data from GitHub…')
})

describe('stop', () => {
  it('no action starts once the request was stopped, and the next message is unaffected', async () => {
    const run = vi.fn(async () => ({ ok: true, message: 'ok' }))
    ACTIONS.probeAction = { name: 'probeAction', group: 'application', description: 'probe', risk: 'low', schema: z.object({}), run }
    beginTurn('first'); cancelActivity()
    expect((await runAction('probeAction', {})).status).toBe('failed')
    expect(run).not.toHaveBeenCalled()
    const done = beginTurn('second')
    expect((await runAction('probeAction', {})).status).toBe('ok')
    done()
  })
  it('cancels a web search that is already out', async () => {
    await useApp.getState().patchSettings({ agentWebSearch: true })
    beginTurn('explain octopuses')
    const f = ((_u: string, o: RequestInit) => new Promise((_res, rej) => o.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))) as unknown as typeof fetch
    const pending = webSearch('octopus', f)
    cancelActivity()
    expect((await pending).ok).toBe(false)
  })
})

describe('the orb follows the status', () => {
  it.each([
    [null, 'idle'], ['Analysing your question…', 'analysing'], ['Searching Wikipedia…', 'searching'], ['Retrieving your emails…', 'retrieving'],
    ['Designing your automation…', 'planning'], ['Creating your new task…', 'executing'], ['Checking connection status…', 'connecting'],
    ['Checking whether the action succeeded…', 'verifying'], ['Verifying workflow results…', 'verifying'], ['Preparing a response…', 'responding'],
  ] as const)('%s → %s', (status, state) => expect(orbStateFor(status)).toBe(state))
})

describe('Wikipedia answers', () => {
  it.each([['who is gandhi', 'gandhi'], ['Who is Gandhi?', 'Gandhi'], ['what is india', 'india'], ['tell me about chennai', 'chennai'], ['octopus', 'octopus']])('“%s” is looked up as “%s”', async (asked, searched) => {
    await useApp.getState().patchSettings({ agentWebSearch: true })
    let url = ''
    await webSearch(asked, (async (u: string) => { url ||= String(u); return { json: async () => ['q', []] } }) as unknown as typeof fetch)
    expect(new URL(url).searchParams.get('search')).toBe(searched)
  })
  it.each([
    ['https://thumb.wikimedia.org/flag.png', 'https://thumb.wikimedia.org/flag.png'],
    ['https://example.com/tracker.png', undefined],
  ])('takes the article picture only from Wikimedia: %s', async (source, image) => {
    await useApp.getState().patchSettings({ agentWebSearch: true })
    const f = (async (u: string) => ({ json: async () => (String(u).includes('opensearch') ? ['q', ['India']] : { extract: 'A country.', description: 'Country in South Asia', thumbnail: { source } }) })) as unknown as typeof fetch
    expect(await webSearch('india', f)).toMatchObject({ ok: true, description: 'Country in South Asia', ...(image ? { image } : {}) })
    expect(((await webSearch('india', f)) as { image?: string }).image).toBe(image)
  })
})
