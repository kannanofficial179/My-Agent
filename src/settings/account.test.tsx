/** Account page states, with sign-in and the cloud stood in for. Nothing reaches Firebase. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AccountCard } from '@/components/AccountCard'
import { useAuth } from '@/lib/auth'
import * as cloud from '@/lib/cloud'
import { useMusicSync } from '@/music/sync'

vi.mock('@/lib/firebase', async (real) => ({ ...(await real<typeof import('@/lib/firebase')>()), firebaseConfigured: true }))

const user = { uid: 'u1', name: 'Test Person', email: 'test@example.com' }
beforeEach(() => { useAuth.setState({ user: user as never, busy: false, error: null }); cloud.useCloud.setState({ status: 'ok', lastSyncedAt: Date.now(), message: null }); useMusicSync.setState({ state: 'off', at: 0, pending: 0, message: '' }) })
afterEach(() => { cleanup(); vi.restoreAllMocks(); useAuth.setState({ user: null }) })

describe('account', () => {
  it('offers sign-in when signed out', () => {
    useAuth.setState({ user: null })
    render(<AccountCard />)
    expect(screen.getByText('Not signed in')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeTruthy()
  })
  it('shows the last save, pending music changes and failures', () => {
    useMusicSync.setState({ state: 'error', pending: 3, message: 'Rules block this' })
    cloud.useCloud.setState({ status: 'error', message: 'Can’t reach the cloud' })
    render(<AccountCard />)
    expect(screen.getByText(/Last saved to the cloud/)).toBeTruthy()
    expect(screen.getByText(/3 changes waiting/)).toBeTruthy()
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(expect.arrayContaining(['Can’t reach the cloud', 'Rules block this']))
    expect((screen.getByRole('button', { name: 'Sync now' }) as HTMLButtonElement).disabled).toBe(false)
  })
  it('syncs once however often it is pressed', async () => {
    let finish = (_: boolean) => {}
    const push = vi.spyOn(cloud, 'pushToCloud').mockImplementation(() => new Promise<boolean>((r) => { finish = r }))
    render(<AccountCard />)
    const button = screen.getByRole('button', { name: 'Sync now' })
    fireEvent.click(button); fireEvent.click(button)
    expect(push).toHaveBeenCalledTimes(1)
    finish(true)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sync now' })).toHaveProperty('disabled', false))
  })
  it('asks before restoring and keeps the question open if it fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pull = vi.spyOn(cloud, 'pullFromCloud').mockImplementation(async () => { cloud.useCloud.setState({ status: 'error', message: 'The cloud copy is incomplete.' }); return 0 })
    render(<AccountCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Restore from cloud…' }))
    expect(pull).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('incomplete'))
  })
})
