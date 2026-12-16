import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const confirm = vi.hoisted(() => vi.fn<(title: string) => Promise<boolean>>())
vi.mock('@/components/Dialogs', async (orig) => ({ ...(await orig<object>()), askConfirm: confirm }))

import Tasks from '@/pages/Tasks'
import { usePA } from './store'
import { addDays, dateKey } from './logic'
import type { Task } from '@/db/types'

const today = dateKey(new Date())
const task = (id: string, o: Partial<Task> = {}): Task => ({ id, title: id, priority: 'normal', deadline: false, done: false, createdAt: 1, ...o })
const deleteTask = vi.fn(async () => {})
const updateTask = vi.fn(async (_id: string, _patch: Partial<Task>) => {})
const addTask = vi.fn(async (t: Partial<Task> & { title: string }) => task('new', t))
const show = (tasks: Task[], url = '/tasks') => {
  usePA.setState({ tasks, deleteTask, updateTask, addTask })
  return render(<MemoryRouter initialEntries={[url]}><Tasks /></MemoryRouter>)
}

beforeEach(() => { vi.clearAllMocks() })
afterEach(cleanup)

describe('Tasks page', () => {
  it('asks before deleting', async () => {
    show([task('Pay bill')])
    confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByLabelText('Delete Pay bill'))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(deleteTask).not.toHaveBeenCalled()
    confirm.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByLabelText('Delete Pay bill'))
    await waitFor(() => expect(deleteTask).toHaveBeenCalledWith('Pay bill'))
  })

  it('leaves an undated task undated when it is edited', async () => {
    show([task('Buy charger')])
    fireEvent.click(screen.getByLabelText('Edit Buy charger'))
    expect((screen.getByLabelText('Due date') as HTMLInputElement).value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateTask).toHaveBeenCalledTimes(1))
    expect(updateTask.mock.calls[0][1].due).toBeUndefined()
  })

  it('starts a task added from Upcoming on tomorrow', () => {
    show([], '/tasks?f=upcoming')
    fireEvent.click(screen.getByRole('button', { name: 'New task' }))
    expect((screen.getByLabelText('Due date') as HTMLInputElement).value).toBe(addDays(today, 1))
  })

  it('switches to a tab that shows the new task when the current one would not', async () => {
    show([], '/tasks?f=upcoming')
    fireEvent.click(screen.getByRole('button', { name: 'New task' }))
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Today after all' } })
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: today } })
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: /^All open/ }).getAttribute('aria-checked')).toBe('true'))
  })

  it('lists completed tasks most recently finished first', () => {
    show([
      task('old', { done: true, doneAt: 1000, due: '2020-01-01' }),
      task('newest', { done: true, doneAt: 3000 }),
      task('middle', { done: true, doneAt: 2000, due: '2021-01-01' }),
    ], '/tasks?f=done')
    expect(screen.getAllByTestId('task-row').map((r) => r.querySelector('.line-through')!.textContent)).toEqual(['newest', 'middle', 'old'])
  })

  it('points to the tab that holds a search match', () => {
    show([task('Open one'), task('Finished report', { done: true, doneAt: 1 })])
    fireEvent.change(screen.getByLabelText('Search tasks'), { target: { value: 'report' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 in Completed' }))
    expect(screen.getAllByTestId('task-row')).toHaveLength(1)
    expect(screen.getByText('Finished report')).toBeTruthy()
  })
})
