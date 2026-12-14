import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import Settings from '@/pages/Settings'
import { handleMessage } from '@/agent/dialogue'
import { runAction } from '@/agent/pipeline'
import { MODULES, modulesForLink } from './modules'
import { historyHidden, veil } from './notices'
import { checkPin, isLocked, lockAll, reloadLock, removeLock, setAutoLock, setCredential, setModule, setPin, unlock, useLock, watchVisibility } from './store'
import { Guard, Private } from './ui/Guard'

const PIN = '2468'
beforeEach(async () => { removeLock(); localStorage.clear(); await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); await useApp.getState().reload(); await usePA.getState().load() })
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })

const protect = async (...ids: ('people' | 'notes' | 'progress' | 'tasks')[]) => { await setPin(PIN); ids.forEach((id) => setModule(id, true)) }
const mounted = vi.fn()
const Secret = ({ name }: { name: string }) => { mounted(name); return <p>{name} content</p> }
const app = (at: string) => render(
  <MemoryRouter initialEntries={[at]}>
    <Link to="/notes">go notes</Link><Link to="/open">go open</Link><Link to="/progress?tab=people">go people</Link><Link to="/progress">go overview</Link>
    <Routes>
      <Route path="/notes" element={<Guard module="notes"><Secret name="Notes" /></Guard>} />
      <Route path="/progress" element={<Guard module="progress" tabs={{ people: 'people' }}><Secret name="Progress" /></Guard>} />
      <Route path="/open" element={<Guard module="tasks"><Secret name="Open" /></Guard>} />
    </Routes>
  </MemoryRouter>,
)
const enterPin = async (u: ReturnType<typeof userEvent.setup>, pin = PIN) => {
  await u.type(await screen.findByLabelText('PIN'), pin); await u.click(screen.getByRole('button', { name: 'Unlock' }))
}

describe('a locked page', () => {
  beforeEach(() => mounted.mockClear())
  it('is never rendered before authentication, on a direct visit', async () => {
    await protect('notes')
    const u = userEvent.setup(); app('/notes')
    expect(screen.getByTestId('lock-screen')).toHaveTextContent('Notes is locked'); expect(mounted).not.toHaveBeenCalled()
    await enterPin(u, '1111'); expect(await screen.findByRole('alert')).toHaveTextContent('Wrong PIN'); expect(mounted).not.toHaveBeenCalled()
    await enterPin(u); expect(await screen.findByText('Notes content')).toBeInTheDocument()
  })
  it('locks again on leaving, leaves other pages alone, and a reload forgets every unlock', async () => {
    await protect('notes')
    const u = userEvent.setup(); app('/notes'); await enterPin(u); await screen.findByText('Notes content')
    await u.click(screen.getByRole('link', { name: 'go open' })); expect(screen.getByText('Open content')).toBeInTheDocument()
    await waitFor(() => expect(isLocked('notes')).toBe(true))
    await u.click(screen.getByRole('link', { name: 'go notes' })); expect(screen.getByTestId('lock-screen')).toBeInTheDocument()
    unlock(['notes']); act(() => reloadLock()); expect(isLocked('notes')).toBe(true)
  })
  it('stays open for the chosen grace time', async () => {
    await protect('notes'); setAutoLock(60)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const u = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) }); app('/notes'); await enterPin(u); await screen.findByText('Notes content')
    await u.click(screen.getByRole('link', { name: 'go open' }))
    await act(() => vi.advanceTimersByTimeAsync(30_000)); expect(isLocked('notes')).toBe(false)
    await act(() => vi.advanceTimersByTimeAsync(31_000)); expect(isLocked('notes')).toBe(true)
  })
  it('a tab inside a page has its own lock, and tab changes do not relock the page', async () => {
    await protect('progress', 'people')
    const u = userEvent.setup(); app('/progress'); await enterPin(u); await screen.findByText('Progress content')
    await u.click(screen.getByRole('link', { name: 'go people' }))
    expect(screen.getByTestId('lock-screen')).toHaveTextContent('People is locked')
    await enterPin(u); await screen.findByText('Progress content')
    await u.click(screen.getByRole('link', { name: 'go overview' }))
    expect(await screen.findByText('Progress content')).toBeInTheDocument(); expect(isLocked('progress')).toBe(false)
  })
  it('several locks are independent, and cards elsewhere hide their content', async () => {
    await protect('notes', 'tasks')
    unlock(['tasks'])
    render(<MemoryRouter><Private modules={['notes']}><p>a note</p></Private><Private modules={['tasks']}><p>a task</p></Private></MemoryRouter>)
    expect(screen.queryByText('a note')).not.toBeInTheDocument(); expect(screen.getByText('a task')).toBeInTheDocument()
  })
  it('locks when the app goes to the background, but not while a file is being chosen', async () => {
    await protect('notes'); const stop = watchVisibility(); const hidden = vi.spyOn(document, 'hidden', 'get')
    const flip = (h: boolean) => { hidden.mockReturnValue(h); document.dispatchEvent(new Event('visibilitychange')) }
    unlock(['notes'])
    const file = document.body.appendChild(Object.assign(document.createElement('input'), { type: 'file' }))
    file.click(); flip(true); flip(false); expect(isLocked('notes')).toBe(false)
    flip(true); expect(isLocked('notes')).toBe(true)
    file.remove(); stop()
  })
})

describe('the PIN and the device key', () => {
  it('stores only a salted hash and slows down guessing', async () => {
    await protect('notes')
    expect(localStorage.getItem('hobbay-privacy')).not.toContain(PIN)
    for (let i = 0; i < 4; i++) expect((await checkPin('0000')).ok).toBe(false)
    expect(await checkPin('0000')).toMatchObject({ message: expect.stringContaining('Wait 30 seconds') })
    reloadLock()
    expect(await checkPin(PIN)).toMatchObject({ ok: false, message: expect.stringContaining('Too many') })
  }, 20_000)
  const device = (flags: number) => {
    const get = vi.fn(async ({ publicKey }: { publicKey: { challenge: Uint8Array } }) => {
      const challenge = btoa(String.fromCharCode(...publicKey.challenge)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      const data = new Uint8Array(37); data[32] = flags
      return { rawId: new Uint8Array([1, 2, 3]).buffer, response: { clientDataJSON: new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge })), authenticatorData: data.buffer } }
    })
    Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get } })
    return get
  }
  it('unlocks with the device when it verifies the person', async () => {
    await protect('notes'); setCredential('AQID')
    const get = device(0x05); app('/notes')
    expect(await screen.findByText('Notes content')).toBeInTheDocument(); expect(get).toHaveBeenCalled()
  })
  it('stays locked when the device did not verify the person, and offers the PIN', async () => {
    await protect('notes'); setCredential('AQID')
    device(0x01); const u = userEvent.setup(); app('/notes')
    await u.click(await screen.findByRole('button', { name: 'Unlock' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('did not confirm'); expect(screen.queryByText('Notes content')).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Use PIN instead' })); await enterPin(u)
    expect(await screen.findByText('Notes content')).toBeInTheDocument()
  })
})

describe('no way round through Bobo, notifications or settings', () => {
  it('Bobo neither reads nor changes a locked page, while automations the person built still run', async () => {
    await protect('notes'); await usePA.getState().addNote({ title: 'Diary', body: 'secret' })
    expect((await handleMessage('show my notes')).text).toBe('Notes is locked. Open it and unlock it first.')
    expect(await runAction('searchNotes', { query: 'diary' })).toMatchObject({ status: 'failed', message: expect.stringContaining('locked') })
    expect((await runAction('createNote', { title: 'x', body: 'y' }, { source: 'workflow' })).status).toBe('ok')
    unlock(['notes']); expect((await runAction('searchNotes', { query: 'diary' })).status).toBe('ok')
  })
  it('notifications and old chat messages do not repeat locked content', async () => {
    await protect('tasks')
    expect(veil({ title: 'Call the bank', focus: 'reminders', to: '/' })).toMatchObject({ title: 'Hidden notification' })
    expect(veil({ title: 'Level 3 reached', to: '/profile' }).title).toBe('Level 3 reached')
    expect(historyHidden()).toBe(true)
    lockAll(); unlock(['tasks']); expect(historyHidden()).toBe(false)
  })
  it('every lockable page is recognised from its link', () => {
    for (const m of MODULES) expect(modulesForLink(m.path), m.id).toContain(m.id)
    expect(modulesForLink('/NOTES/')).toEqual(['notes'])
  })
  const settings = (s: string) => render(<MemoryRouter initialEntries={[`/settings?s=${s}`]}><Settings /></MemoryRouter>)
  it('once a PIN exists, the lock settings and data export ask for it', async () => {
    const u = userEvent.setup(); settings('privacy')
    await u.type(screen.getByLabelText('New PIN'), PIN); await u.type(screen.getByLabelText('Repeat PIN'), PIN)
    await u.click(screen.getByRole('button', { name: 'Set PIN' }))
    const toggle = await screen.findByRole('switch', { name: 'People' })
    await u.click(toggle); expect(useLock.getState().config.modules).toEqual(['people'])
    cleanup(); act(() => reloadLock())
    for (const page of ['privacy', 'data']) { settings(page); expect(screen.getByTestId('lock-screen')).toHaveTextContent('Privacy settings are locked'); cleanup() }
  }, 20_000)
})
