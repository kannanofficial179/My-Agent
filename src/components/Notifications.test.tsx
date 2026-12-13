import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { useApp } from '@/store/app'
import { Notifications } from './Notifications'

vi.mock('@/lib/sysNotify', () => ({ sysNotify: vi.fn(async () => undefined) }))
const reset = () => { localStorage.clear(); useApp.setState({ notices: [], toasts: [] }) }
const add = (title: string, at?: number) => { useApp.getState().notify({ title, kind: 'info', body: `${title} body` }); if (at) useApp.setState((s) => ({ notices: s.notices.map((n, i) => (i === 0 ? { ...n, at } : n)) })) }
const show = () => render(<MemoryRouter><Notifications /></MemoryRouter>)
beforeEach(reset)

describe('notifications', () => {
  it('survive a reload, and keep which ones were read', () => {
    add('One'); add('Two'); useApp.getState().markNoticeRead(useApp.getState().notices.find((n) => n.title === 'One')!.id)
    const saved = JSON.parse(localStorage.getItem('gm-notices')!) as { title: string; read?: boolean }[]
    expect(saved.map((n) => [n.title, !!n.read]).sort()).toEqual([['One', true], ['Two', false]])
  })
  it('the bell counts only unread ones and shows older ones in the list', async () => {
    add('Old one', Date.now() - 3 * 86400000); add('Fresh one'); useApp.getState().markNoticeRead(useApp.getState().notices[1].id)
    show(); expect(screen.getByTestId('unread-count')).toHaveTextContent('1')
    await userEvent.click(screen.getByRole('button', { name: /notifications, 1 unread/i }))
    const dialog = screen.getByRole('dialog', { name: 'Notifications' })
    expect(within(dialog).getByText('Earlier')).toBeInTheDocument(); expect(within(dialog).getByText('Old one')).toBeInTheDocument(); expect(within(dialog).getByText('Today')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('tab', { name: /unread/i }))
    expect(within(dialog).queryByText('Old one')).toBeNull(); expect(within(dialog).getByText('Fresh one')).toBeInTheDocument()
  })
  it('opening one marks it read, mark all read clears the badge, delete removes only that one', async () => {
    add('A'); add('B'); add('C'); show()
    await userEvent.click(screen.getByRole('button', { name: /notifications/i }))
    await userEvent.click(screen.getByRole('button', { name: /unread: a/i }))
    expect(useApp.getState().notices.find((n) => n.title === 'A')?.read).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: /delete b/i })); expect(useApp.getState().notices.map((n) => n.title).sort()).toEqual(['A', 'C'])
    await userEvent.click(screen.getByRole('button', { name: /mark all read/i })); expect(useApp.getState().notices.every((n) => n.read)).toBe(true); expect(screen.queryByTestId('unread-count')).toBeNull()
    await userEvent.click(screen.getByRole('tab', { name: /unread/i })); expect(screen.getByText(/all caught up/i)).toBeInTheDocument()
  })
})
