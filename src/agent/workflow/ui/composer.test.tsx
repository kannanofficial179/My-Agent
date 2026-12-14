import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import { engine } from '../engine'
import { Composer } from './Composer'

beforeEach(async () => { engine.stop(); await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); localStorage.clear(); await useApp.getState().reload() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const open = () => render(<MemoryRouter><Composer /></MemoryRouter>)
const create = async (u: ReturnType<typeof userEvent.setup>, said: string) => {
  await u.type(screen.getByLabelText('What should happen?'), said)
  await u.click(screen.getByRole('button', { name: 'Create draft' }))
  return screen.findByTestId('draft-preview')
}
const useProvider = () => useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://ai.example.test/v1' })

describe('creating an automation', () => {
  it('the screenshot request is previewed without ever calling the provider', async () => {
    await useProvider()
    const f = vi.spyOn(globalThis, 'fetch')
    const u = userEvent.setup(); open()
    const preview = await create(u, 'every sunday 6AM need a weekly report of API limits then play tamil songs then play chess')
    expect(within(preview).getAllByTestId('preview-step')).toHaveLength(4)
    expect(preview).toHaveTextContent('Ready to review'); expect(preview).toHaveTextContent('Play Tamil songs')
    expect(f).not.toHaveBeenCalled()
    expect((await engine.list())[0]).toMatchObject({ draft: true, enabled: false })

    await u.type(screen.getByLabelText('Change this draft'), 'change the time to 7 AM{Enter}')
    await waitFor(async () => expect((await engine.list())[0].trigger).toMatchObject({ time: '07:00' }))
    await u.type(screen.getByLabelText('Change this draft'), 'add one more action{Enter}')
    expect(await screen.findByText('What should the new step do?')).toBeInTheDocument()
    expect(await engine.list()).toHaveLength(1)
  })
  it('a failing provider leaves the local draft and the request in place, and retry can succeed', async () => {
    await useProvider()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 401 }))
    const u = userEvent.setup(); open()
    const said = 'every day at 8 am show my tasks then order a pizza'
    const preview = await create(u, said)
    const status = await screen.findByRole('status', { name: 'AI provider status' })
    expect(status).toHaveTextContent('AI provider unavailable'); expect(status).toHaveTextContent('Your draft was built on this device')
    expect(preview).toHaveTextContent('1 thing to set up'); expect(screen.getByLabelText('What should happen?')).toHaveValue(said)
    const [before] = await engine.list()

    const plan = { name: 'Morning tasks', trigger: { type: 'schedule', time: '08:00' }, steps: [{ action: 'showDailySummary', params: {} }] }
    f.mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(plan) } }] })))
    await u.click(screen.getByRole('button', { name: 'Retry connection' }))
    expect(await screen.findByText(/Planned with your AI provider/)).toBeInTheDocument()
    const after = await engine.list()
    expect(after).toHaveLength(1); expect(after[0]).toMatchObject({ id: before.id, name: 'Morning tasks', draft: true })
  })
  it('the draft is still there after leaving the page', async () => {
    const u = userEvent.setup(); open()
    await create(u, 'every day at 8 am show my tasks')
    cleanup(); open()
    expect(await screen.findByTestId('draft-preview')).toBeInTheDocument()
    expect(screen.getByLabelText('What should happen?')).toHaveValue('every day at 8 am show my tasks')
  })
})
