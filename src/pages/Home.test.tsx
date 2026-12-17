import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { HomeTabs } from './Home'
import { Notifications } from '@/components/Notifications'
import { useApp } from '@/store/app'

vi.mock('@/lib/sysNotify', () => ({ sysNotify: vi.fn(async () => undefined) }))
// the way the app shell mounts it: the panel once, with no bell of its own
const show = (tab: 'home' | 'routines' = 'home') => render(<MemoryRouter><HomeTabs tab={tab} set={() => {}} /><Notifications bell={false} /></MemoryRouter>)
beforeEach(() => { localStorage.clear(); useApp.setState({ notices: [], toasts: [] }) })
afterEach(cleanup)

it('the bell sits after the Home and Daily Routines tabs, on both of them', () => {
  for (const tab of ['home', 'routines'] as const) {
    const { container, unmount } = show(tab)
    const row = container.firstElementChild!
    expect(row.firstElementChild?.getAttribute('role')).toBe('radiogroup')
    expect(row.lastElementChild?.getAttribute('aria-label')).toBe('Notifications')
    unmount()
  }
})

it('the bell counts what has not been read and opens the one list', async () => {
  useApp.getState().notify({ title: 'Alarm rang', kind: 'info' }); useApp.getState().notify({ title: 'Update available', kind: 'info' })
  show()
  const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' })
  expect(screen.getByTestId('home-unread').textContent).toBe('2')
  await userEvent.click(bell)
  const dialog = await screen.findByRole('dialog', { name: 'Notifications' })
  expect(within(dialog).getByText('Alarm rang')).toBeTruthy()
  expect(screen.getAllByRole('dialog', { name: 'Notifications' })).toHaveLength(1)
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull())
})

it('shows no badge when everything is read', () => {
  show()
  expect(screen.queryByTestId('home-unread')).toBeNull()
})
