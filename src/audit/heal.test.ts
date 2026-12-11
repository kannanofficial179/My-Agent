/** Failures are injected here, into a throwaway test database and a stand-in network. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '@/db/db'
import { dropContextCache } from '@/agent/context'
import { handleMessage } from '@/agent/dialogue'
import { shouldReload } from '@/components/Recover'
import { resilientFetch } from '@/lib/resilient'
import { usePA } from '@/pa/store'
import { request } from '@/plugins/center/http'
import { useApp } from '@/store/app'
import { clearDiagnostics, execute, forgetAudits, getAudit, onHold, repairHistory, runAudit, setChecks, undoLast } from './engine'
import { healthRound, setPolicy, useHealth } from './monitor'
import type { Check, Found } from './types'

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); forgetAudits(); setChecks()
  localStorage.clear(); sessionStorage.clear(); setPolicy({ low: false, ops: [] }); useHealth.setState({ at: 0 })
  await useApp.getState().reload(); await usePA.getState().load()
})
const realFetch = globalThis.fetch
afterEach(() => { vi.stubGlobal('fetch', realFetch); vi.restoreAllMocks() })

const answers = (...codes: (number | 'drop')[]) => {
  const f = vi.fn(async () => { const c = codes.length > 1 ? codes.shift()! : codes[0]; if (c === 'drop') throw new TypeError('Failed to fetch'); return new Response('{"ok":true}', { status: c }) })
  vi.stubGlobal('fetch', f)
  return f
}
const quick = { baseMs: 1, maxMs: 20 }

describe('requests', () => {
  it('tries a passing failure again and succeeds', async () => {
    const f = answers('drop', 503, 200)
    expect((await resilientFetch('https://x/a', {}, quick)).status).toBe(200)
    expect(f).toHaveBeenCalledTimes(3)
  })
  it('stops after the last try instead of looping', async () => {
    const f = answers(503)
    expect((await resilientFetch('https://x/b', {}, quick)).status).toBe(503)
    expect(f).toHaveBeenCalledTimes(3)
  })
  it('does not retry a refused sign-in', async () => {
    const f = answers(401)
    await expect(request('GitHub', 'https://x/c')).rejects.toMatchObject({ code: 'expired' })
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('does not wait out a long Retry-After', async () => {
    const f = vi.fn(async () => new Response('', { status: 429, headers: { 'retry-after': '3600' } })); vi.stubGlobal('fetch', f)
    expect((await resilientFetch('https://x/d', {}, quick)).status).toBe(429)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('shares one call between identical requests, and both can read it', async () => {
    const f = answers(200)
    const [a, b] = await Promise.all([resilientFetch('https://x/e'), resilientFetch('https://x/e')])
    expect(f).toHaveBeenCalledTimes(1)
    expect([await a.json(), await b.json()]).toEqual([{ ok: true }, { ok: true }])
  })
  it('never sends a write twice', async () => {
    const f = answers(503)
    await resilientFetch('https://x/f', { method: 'POST' }, quick)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('can be cancelled while waiting', async () => {
    answers(503); const stop = new AbortController()
    const job = resilientFetch('https://x/g', { signal: stop.signal }, { baseMs: 5000 })
    setTimeout(() => stop.abort(), 5)
    await expect(job).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('the database', () => {
  it('opens again after a failed open, with the data still there', async () => {
    await (await getDb()).put('notes', { id: 'n', title: 'Keep me', body: '', pinned: false, createdAt: 1, updatedAt: 1 })
    await closeDb()
    // a real asynchronous failure: asking for an older version than the one on disk
    const real = indexedDB.open.bind(indexedDB)
    const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce((name) => real(name, 1))
    await expect(getDb()).rejects.toMatchObject({ name: 'VersionError' })
    open.mockRestore()
    expect((await (await getDb()).get('notes', 'n'))?.title).toBe('Keep me')
  })
})

describe('a screen that fails to draw', () => {
  it('reloads once for a stale file, never in a loop, and never for an ordinary bug', () => {
    const stale = new Error('Failed to fetch dynamically imported module: /assets/Music-abc.js')
    expect(shouldReload(stale, 100_000)).toBe(true)
    expect(shouldReload(stale, 110_000)).toBe(false)
    expect(shouldReload(new TypeError('x is undefined'), 900_000)).toBe(false)
  })
})

/** A stand-in problem backed by a real note record, so rollback has something true to put back. */
function noteCheck(o: { id?: string; solve?: boolean; throws?: boolean; loses?: boolean; breaks?: boolean; touch?: boolean; runs?: { n: number } } = {}): Check {
  const id = o.id ?? 'x.note'
  return {
    id, area: 'Notes',
    async run() {
      const note = await (await getDb()).get('notes', 'n')
      const base: Omit<Found, 'id' | 'title'> = { explanation: '', module: 'Notes', priority: 'medium', kind: 'bug', improvement: '', complexity: 'small', execution: 'auto', changes: ['Rewrites a note.'] }
      const found: Found[] = []
      if (note?.title === 'broken' || note?.body === 'half') found.push({
        ...base, id, title: 'Broken note', reversible: true,
        fix: {
          touches: o.touch === false ? undefined : async () => [{ store: 'notes', key: 'n' }],
          run: async () => {
            if (o.runs) o.runs.n++
            const db = await getDb()
            if (o.loses) { await db.delete('notes', 'n'); return 'Done.' }
            await db.put('notes', { ...note!, title: o.solve === false ? 'broken' : o.breaks ? 'worse' : 'fine', body: o.solve === false || o.throws ? 'half' : '' })
            if (o.throws) throw new Error('stopped half way')
            return 'Done.'
          },
        },
      })
      if (note?.title === 'worse') found.push({ ...base, id: 'x.worse', title: 'A new problem' })
      return { state: 'healthy', note: '', findings: found }
    },
  }
}
const seed = async () => { await (await getDb()).put('notes', { id: 'n', title: 'broken', body: '', pinned: false, createdAt: 1, updatedAt: 1 }) }
const note = async () => (await getDb()).get('notes', 'n')
async function repair(check: Check) {
  setChecks([check]); const a = await runAudit(); await execute(a.id, [check.id])
  return getAudit(a.id)!.tasks.find((t) => t.id === check.id)!
}

describe('verification and rollback', () => {
  it.each([
    ['does not solve it', { solve: false }, 'still there'],
    ['stops half way', { throws: true }, 'put back'],
    ['loses a record', { loses: true }, 'went missing'],
    ['causes a new problem', { breaks: true }, 'new problem'],
  ])('rolls back a repair that %s', async (_, o, why) => {
    await seed()
    const t = await repair(noteCheck(o))
    expect(t.status).toBe('rolled_back')
    expect(t.message).toContain(why)
    expect(await note()).toMatchObject({ title: 'broken', body: '' })
  })

  it('says unverified when the result cannot be checked', async () => {
    await seed()
    let calls = 0; const real = noteCheck()
    const t = await repair({ ...real, run: async () => { if (++calls > 3) throw new Error('check unavailable'); return real.run() } })
    expect(t.status).toBe('unverified')
  })

  it('records what happened, without the user’s own words, and keeps it across a reload', async () => {
    await seed()
    const check = noteCheck()
    setChecks([{ ...check, run: async () => { const r = await check.run(); return { ...r, findings: r.findings?.map((f) => ({ ...f, title: 'Fix “My secret plan”' })) } } }])
    const a = await runAudit(); await execute(a.id, ['x.note'])
    forgetAudits(); dropContextCache(); await closeDb()
    const [r] = await repairHistory()
    expect(r).toMatchObject({ findingId: 'x.note', outcome: 'completed', trigger: 'you', canUndo: true, risk: 'medium' })
    expect(r.title).toBe('Fix “…”')
    await clearDiagnostics()
    expect(await repairHistory()).toEqual([])
    expect(await note()).toMatchObject({ title: 'fine' })
  })
})

describe('coming back', () => {
  it('is reported as a regression, more urgently, until it was your own undo', async () => {
    await seed()
    await repair(noteCheck())
    await seed()
    const again = await runAudit()
    expect(again.tasks[0]).toMatchObject({ priority: 'high', regression: { times: 1 } })
    expect((await handleMessage('check whether it happens again')).text).toContain('came back')
  })

  it('is not a regression after you undo the repair', async () => {
    await seed()
    await repair(noteCheck())
    await undoLast()
    expect((await runAudit()).tasks[0].regression).toBeUndefined()
  })

  it('stops automatic attempts after repeated failures', async () => {
    await seed()
    const runs = { n: 0 }
    setChecks([noteCheck({ solve: false, runs })]); setPolicy({ low: false, ops: [{ id: 'x.note', title: 'Broken note' }] })
    for (let i = 0; i < 5; i++) await healthRound()
    expect(runs.n).toBe(2)
    expect(await onHold('x.note')).toContain('stopped retrying')
  })
})

describe('repairing by itself', () => {
  it('does nothing until you allow it', async () => {
    await seed(); setChecks([noteCheck()])
    expect(await healthRound()).toEqual([])
    expect(await note()).toMatchObject({ title: 'broken' })
  })

  it('“low risk” does not cover a repair that rewrites records; naming it does', async () => {
    await seed(); setChecks([noteCheck()]); setPolicy({ low: true, ops: [] })
    expect(await healthRound()).toEqual([])
    setPolicy({ low: true, ops: [{ id: 'x.note', title: 'Broken note' }] })
    expect(await healthRound()).toEqual(['x.note'])
    expect(await note()).toMatchObject({ title: 'fine' })
    expect((await repairHistory())[0].trigger).toBe('automatic')
  })

  it('runs a low-risk repair once, not again after it worked', async () => {
    await seed(); const runs = { n: 0 }
    setChecks([noteCheck({ touch: false, runs })]); setPolicy({ low: true, ops: [] })
    await healthRound(); await healthRound()
    expect(runs.n).toBe(1)
  })

  it('never runs something that needs approval', async () => {
    await (await getDb()).put('playlists', { id: 'p', name: 'Road', trackIds: ['gone'], favourite: false, createdAt: 1, updatedAt: 1 })
    setPolicy({ low: true, ops: [{ id: 'music.deadRefs', title: '' }] })
    expect(await healthRound()).not.toContain('music.deadRefs')
    expect((await (await getDb()).get('playlists', 'p'))?.trackIds).toEqual(['gone'])
  })
})

describe('asking Bobo', () => {
  const playlist = async () => { await (await getDb()).put('playlists', { id: 'p', name: 'Road', trackIds: ['gone'], favourite: false, createdAt: 1, updatedAt: 1 }) }

  it('“fix the music issue” explains the cause and the change first, then does it on yes', async () => {
    await playlist()
    const said = await handleMessage('fix the music issue')
    expect(said.text).toContain('Cause (unknown)')
    expect(said.text).toContain('Shall I do the repair?')
    expect((await (await getDb()).get('playlists', 'p'))?.trackIds).toEqual(['gone'])
    const next = await handleMessage('yes')
    expect(next.text).toContain('approval')              // high risk: still asks, showing the change
    await vi.waitFor(async () => expect((await handleMessage('show the audit')).cards?.[0].auditId).toBeTruthy())
    await vi.waitFor(() => expect(getAudit(next.cards![0].auditId!)!.tasks[0].status).toBe('waiting_approval'))
  })

  it('“is everything working” keeps untested apart from healthy', async () => {
    const r = await handleMessage('is everything working?')
    const healthy = /Checked and healthy: (.*)/.exec(r.text)![1]
    expect(healthy).not.toMatch(/Music playback|Navigation|Source code|Performance/)
    expect(r.text).toMatch(/Not tested: .*Navigation/)
  })

  it('“repair all low-risk issues” leaves the others alone', async () => {
    await playlist()
    const r = await handleMessage('repair all low-risk issues')
    expect(r.text).toContain('no low-risk repair')
    expect((await (await getDb()).get('playlists', 'p'))?.trackIds).toEqual(['gone'])
  })
})
