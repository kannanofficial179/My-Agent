/** The whole Settings module: every page renders, and controls change what is actually stored. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Settings from '@/pages/Settings'
import { useApp } from '@/store/app'
import * as db from '@/db/db'
import { DEFAULT_SETTINGS, type Settings as S } from '@/db/types'
import { useAuth } from '@/lib/auth'
import { listMemories, putMemory } from '@/agent/memory'
import { SECTIONS, searchSettings } from './sections'
import { useSaving } from './save'
import { deleteEverything } from './DataPage'
import { urlProblem } from '@/agent/ui/AssistantSettings'

const open = (s?: string) => render(<MemoryRouter initialEntries={[s ? `/settings?s=${s}` : '/settings']}><Settings /></MemoryRouter>)
const stored = async () => (await db.getSettingsRaw()) as unknown as S
const sw = (name: string) => screen.getByRole('switch', { name }) as HTMLInputElement
const dialog = () => screen.getByRole('dialog')
const press = (name: string | RegExp, scope: HTMLElement = document.body) => fireEvent.click(within(scope).getByRole('button', { name }))

beforeEach(async () => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  await db.wipeAll(); localStorage.clear()
  useApp.setState({ settings: { ...DEFAULT_SETTINGS }, notices: [], toasts: [] })
  useSaving.setState({ state: 'idle', message: '' })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('navigation', () => {
  it('lists every page once, grouped', () => {
    open()
    const links = within(screen.getByRole('navigation', { name: 'Settings sections' })).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href')).sort()).toEqual(SECTIONS.map((s) => `/settings?s=${s.id}`).sort())
  })
  it.each(SECTIONS.map((s) => [s.id, s.label]))('opens %s with a way back', async (id, label) => {
    open(id)
    expect(screen.getByRole('heading', { level: 1, name: label })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'All settings' }).getAttribute('href')).toBe('/settings')
    await act(() => new Promise((r) => setTimeout(r, 30)))   // let the page finish reading
  })
  it('follows a row to its page and back', async () => {
    open()
    fireEvent.click(screen.getByRole('link', { name: /Personalize/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Personalize' })).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'All settings' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy()
  })
  it('finds a setting by name', () => {
    expect(searchSettings('volume')[0].section.id).toBe('play')
    expect(searchSettings('api key').map((h) => h.section.id)).toEqual(expect.arrayContaining(['assistant', 'modules']))
    open()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search settings' }), { target: { value: 'delete all' } })
    expect(within(screen.getByRole('navigation', { name: 'Search results' })).getByRole('link', { name: /Delete all data/ }).getAttribute('href')).toBe('/settings?s=data')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search settings' }), { target: { value: 'zzzz' } })
    expect(screen.getByText(/No setting matches/)).toBeTruthy()
  })
})

const TOGGLES: [string, string, keyof S][] = [
  ['appearance', 'Reduce motion', 'reducedMotion'], ['appearance', 'Show coordinates', 'showCoordinates'], ['appearance', 'Show legal-move dots', 'showLegalMoves'],
  ['appearance', 'Highlight last move', 'highlightLastMove'], ['appearance', 'Piece animations', 'animations'],
  ['notifications', 'Alarm and reminder sound', 'alarmSound'],
  ['play', 'Sound effects', 'sound'], ['play', 'Autosave games after every move', 'autoSave'], ['play', 'Confirm before resigning', 'confirmResign'],
  ['assistant', 'Keep conversation history', 'agentHistory'], ['assistant', 'Allow web search', 'agentWebSearch'], ['assistant', 'Auto-fetch songs from YouTube', 'agentAutoFetch'], ['assistant', 'Use an online AI provider', 'agentOnlineEnabled'],
  ['memory', 'Learn my language preference automatically', 'learnPrefs'],
  ['modules', 'Enable Streaming', 'streamingEnabled'], ['modules', 'Keep watch history', 'watchHistoryOn'], ['modules', 'Show Continue Watching', 'continueWatchingOn'], ['modules', 'Save playback position', 'savePositionOn'],
  ['games', 'Timed mode', 'timed'], ['games', 'Hints enabled', 'hints'], ['games', 'Game sounds', 'gameSound'], ['games', 'Gentle training reminder', 'reminders'],
]

describe('toggles', () => {
  it.each(TOGGLES)('%s: “%s” is stored and survives a restart', async (page, name, key) => {
    open(page)
    const before = DEFAULT_SETTINGS[key] as boolean
    expect(sw(name).checked).toBe(before)
    fireEvent.click(sw(name))
    await waitFor(async () => expect((await stored())[key]).toBe(!before))
    cleanup()
    useApp.setState({ settings: { ...DEFAULT_SETTINGS } })
    await act(() => useApp.getState().init())
    open(page)
    expect(sw(name).checked).toBe(!before)
  })
  it('puts a value back when it cannot be stored, and says so', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(db, 'saveSettingsRaw').mockRejectedValue(new Error('disk full'))
    open('games')
    fireEvent.click(sw('Timed mode'))
    expect((await screen.findByRole('alert')).textContent).toContain('didn’t save')
    expect(sw('Timed mode').checked).toBe(true)
    expect(useApp.getState().settings.timed).toBe(true)
  })
})

describe('selectors and inputs', () => {
  it.each([
    ['play', 'Default AI level', '5', 'defaultLevel', 5],
    ['assistant', 'Voice language', 'ta-IN', 'agentLang', 'ta-IN'],
    ['games', 'Default game on launch', 'chess', 'defaultGame', 'chess'],
  ] as const)('%s: %s', async (page, name, value, key, expected) => {
    open(page)
    fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } })
    await waitFor(async () => expect((await stored())[key]).toBe(expected))
  })
  it.each([
    ['appearance', 'Dark', 'theme', 'dark'], ['appearance', 'Sage', 'boardTheme', 'emerald'],
    ['play', 'Deep (16)', 'analysisDepth', 16], ['games', 'Hard', 'gameDifficulty', 'hard'], ['assistant', '45 min', 'focusMinutes', 45],
  ] as const)('%s: choosing %s', async (page, name, key, expected) => {
    open(page)
    fireEvent.click(screen.getByRole('radio', { name }))
    await waitFor(async () => expect((await stored())[key]).toBe(expected))
  })
  it('applies the theme to the app', async () => {
    open('appearance')
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    fireEvent.click(sw('Reduce motion'))
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(true)
    expect(sw('Piece animations').disabled).toBe(true)
    document.documentElement.classList.remove('reduce-motion')
  })
  it('stores the sliders', async () => {
    open('play')
    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '0.25' } })
    await waitFor(async () => expect((await stored()).volume).toBe(0.25))
    cleanup(); open('games')
    fireEvent.change(screen.getByRole('slider', { name: 'Daily goal in minutes' }), { target: { value: '40' } })
    await waitFor(async () => expect((await stored()).dailyGoalMinutes).toBe(40))
  })
  it('refuses a provider address that is not one', async () => {
    expect(urlProblem('ftp://x')).not.toBe('')
    expect(urlProblem('https://api.example.com/v1')).toBe('')
    useApp.setState({ settings: { ...DEFAULT_SETTINGS, agentOnlineEnabled: true } })
    open('assistant')
    const field = screen.getByLabelText('Provider URL') as HTMLInputElement
    fireEvent.change(field, { target: { value: 'not an address' } }); fireEvent.blur(field)
    expect(screen.getByRole('alert').textContent).toContain('Not saved')
    expect(useApp.getState().settings.agentOnlineUrl).toBe(DEFAULT_SETTINGS.agentOnlineUrl)
    fireEvent.change(field, { target: { value: 'https://api.example.com/v1' } }); fireEvent.blur(field)
    await waitFor(async () => expect((await stored()).agentOnlineUrl).toBe('https://api.example.com/v1'))
  })
  it('hides and stars games, and never hides chess', async () => {
    open('games')
    expect(sw('Show Chess').disabled).toBe(true)
    const other = screen.getAllByRole('switch', { name: /^Show (?!Chess|Continue)/ })[1] as HTMLInputElement
    fireEvent.click(other)
    await waitFor(async () => expect((await stored()).hiddenGames).toHaveLength(1))
    press('Remove Chess from favorites')
    await waitFor(async () => expect((await stored()).favorites).toEqual([]))
  })
})

describe('actions', () => {
  it('adds, edits and (only after asking) deletes a memory', async () => {
    open('memory')
    await screen.findByText(/Nothing yet/)
    fireEvent.change(screen.getByRole('textbox', { name: 'New memory' }), { target: { value: 'I like tea' } })
    press('Save')
    const row = (await screen.findByRole('textbox', { name: /^Memory:/ })) as HTMLInputElement
    expect(row.value).toBe('I like tea')
    fireEvent.change(row, { target: { value: 'I like coffee' } }); fireEvent.blur(row)
    await waitFor(async () => expect((await listMemories())[0].value).toBe('I like coffee'))
    press('Delete I like coffee')
    expect(await listMemories()).toHaveLength(1)
    press('Delete', dialog())
    await waitFor(async () => expect(await listMemories()).toHaveLength(0))
  })
  it('keeps a memory when you cancel', async () => {
    await putMemory({ kind: 'fact', key: 'a', value: 'a', source: 'you' })
    open('memory')
    await screen.findByDisplayValue('a')
    press('Delete a'); press('Cancel', dialog())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await listMemories()).toHaveLength(1)
  })
  it('asks before resetting a game', async () => {
    open('games')
    press('Reset Chess')
    expect(dialog().textContent).toContain('permanently deletes')
    press('Cancel', dialog())
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('counts streaming data and clears it after asking', async () => {
    const d = await db.getDb()
    await d.put('videos', { id: 'v1', title: 'One', createdAt: 1 } as never)
    open('modules')
    await screen.findByText(/1 video, 0 collections/)
    press('Clear streaming data…')
    expect(await d.count('videos')).toBe(1)
    press('Delete everything', dialog())
    await waitFor(async () => expect(await d.count('videos')).toBe(0))
  })
  it('says why a backup file is refused', async () => {
    open('data')
    fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [new File(['not json'], 'x.json')] } })
    expect((await screen.findAllByRole('alert'))[0].textContent).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('shows what a backup holds before restoring it', async () => {
    const { createBackup } = await import('@/db/backup')
    await putMemory({ kind: 'fact', key: 'k', value: 'from backup', source: 'you' })
    const file = new File([await createBackup()], 'b.json')
    await (await db.getDb()).clear('memories')
    open('data')
    fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [file] } })
    await screen.findByRole('dialog')
    expect(dialog().textContent).toContain('memories')
    press('Merge backup', dialog())
    await waitFor(async () => expect((await listMemories()).map((m) => m.value)).toEqual(['from backup']))
  })
  it('requires confirmation to delete everything, and signs out before wiping', async () => {
    open('data')
    press('Delete all data…')
    expect(dialog().textContent).toContain('notes, tasks')
    press('Cancel', dialog())
    cleanup()
    const order: string[] = []
    const signOut = useAuth.getState().signOut
    useAuth.setState({ user: { uid: 'u', name: 'T', email: 't@example.com' } as never, signOut: async () => { order.push('signOut'); useAuth.setState({ user: null }) } })
    vi.spyOn(db, 'wipeAll').mockImplementation(async () => { order.push('wipe') })
    await deleteEverything().catch(() => {})   // jsdom can't reload the page
    expect(order).toEqual(['signOut', 'wipe'])
    useAuth.setState({ user: null, signOut })
  })
})

describe('states', () => {
  it('measures storage, again on request, and protects data from cleanup', async () => {
    await putMemory({ kind: 'fact', key: 'k', value: 'v', source: 'you' })
    open('data')
    await screen.findByText(/Bobo: chats, memory/)
    const again = screen.getByRole('button', { name: 'Measure again' })
    fireEvent.click(again)
    expect(screen.getByRole('button', { name: 'Measuring…' })).toHaveProperty('disabled', true)
    await screen.findByRole('button', { name: 'Measure again' })
    expect((screen.getByRole('button', { name: 'Remove…' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it.each([
    ['default', 'Not allowed yet', 'Allow notifications'],
    ['granted', 'Allowed', 'Send a test'],
    ['denied', 'Blocked', null],
  ] as const)('shows the real notification permission: %s', (permission, label, button) => {
    vi.stubGlobal('Notification', { permission, requestPermission: vi.fn(async () => 'granted') })
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => undefined } })
    open('notifications')
    expect(screen.getByText(label)).toBeTruthy()
    if (button) expect(screen.getByRole('button', { name: button })).toBeTruthy()
    else expect(screen.queryByRole('button', { name: /Allow|test/ })).toBeNull()
    delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker
    vi.unstubAllGlobals()
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('network disabled in tests'))))
  })
  it('says when notifications are not supported', () => {
    open('notifications')
    expect(screen.getByText('Not supported')).toBeTruthy()
  })
  it('does not offer an update while running a development copy', () => {
    open('about')
    expect(screen.getByText('Development copy')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Update app' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('Bobo voice', () => {
  it('keeps its choices', async () => {
    const { useBobo } = await import('@/voice/bobo')
    open('assistant')
    const before = useBobo.getState().prefs.speak
    fireEvent.click(sw('Speak the answer'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Listening timeout' }), { target: { value: '15' } })
    expect(useBobo.getState().prefs).toMatchObject({ speak: !before, timeoutSec: 15 })
    expect(JSON.stringify({ ...localStorage })).toContain('15')
  })
})

describe('plugins', () => {
  it('shows real status and disconnects only after asking', async () => {
    const manager = await import('@/plugins/center/manager')
    const gone = vi.spyOn(manager, 'disconnect').mockResolvedValue()
    vi.spyOn(manager, 'stateOf').mockReturnValue({ connectedAt: 1, account: 'octo' })
    vi.spyOn(manager, 'status').mockReturnValue('connected')
    render(<MemoryRouter initialEntries={['/settings?s=plugins&p=github']}><Settings /></MemoryRouter>)
    expect(screen.getByText('Connected · octo')).toBeTruthy()
    press('Disconnect')
    expect(gone).not.toHaveBeenCalled()
    press('Disconnect', dialog())
    await waitFor(() => expect(gone).toHaveBeenCalledWith('github'))
  })
  it('gives the buttons back when connecting fails outright', async () => {
    const manager = await import('@/plugins/center/manager')
    vi.spyOn(manager, 'connect').mockRejectedValue(new Error('vault locked'))
    render(<MemoryRouter initialEntries={['/settings?s=plugins&p=github']}><Settings /></MemoryRouter>)
    press('Connect')
    expect(await screen.findByText(/didn’t finish/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Connect' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('every control has a name', () => {
  it.each(SECTIONS.map((s) => [s.id]))('%s', async (id) => {
    const { container } = open(id)
    await act(() => new Promise((r) => setTimeout(r, 60)))
    const named = (el: Element) => !!(el.textContent?.trim() || el.getAttribute('aria-label') || el.closest('label')?.textContent?.trim())
    const unnamed = [...container.querySelectorAll('button, a[href], input:not([hidden]), select, textarea')].filter((el) => !named(el))
    expect(unnamed.map((e) => e.outerHTML.slice(0, 120))).toEqual([])
  })
})
