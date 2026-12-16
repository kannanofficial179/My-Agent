import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import WorkflowBuilder from '@/pages/WorkflowBuilder'
import { putWorkflow } from '../../storage'
import { parseWorkflow } from '../nl'
import { NumberInput } from './shared'

beforeEach(() => sessionStorage.clear())

it('a daily reminder uses the time of the automation instead of asking for one', () => {
  const r = parseWorkflow('Every morning at 6 AM, remind me to drink water and exercise', new Date(2026, 11, 16, 12))
  expect(r.status).toBe('ready')
  if (r.status !== 'ready') return
  expect(r.draft.trigger).toMatchObject({ type: 'schedule', time: '06:00' })
  expect(r.draft.steps).toMatchObject([{ action: 'createReminder', params: { at: '{{clock.iso}}' } }])
})

it('a number box can be emptied and retyped', () => {
  const onChange = vi.fn()
  render(<NumberInput value={15} onChange={onChange} />)
  const box = screen.getByRole<HTMLInputElement>('spinbutton')
  fireEvent.change(box, { target: { value: '' } })
  expect(box.value).toBe('')
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.change(box, { target: { value: '20' } })
  expect(onChange).toHaveBeenCalledWith(20)
})

it('unsaved edits are still there after leaving the editor, and can be discarded', async () => {
  await putWorkflow({ id: 'keep', name: 'Say hello', enabled: false, trigger: { type: 'manual' }, steps: [], createdAt: 1, updatedAt: 1 })
  const open = () => render(<MemoryRouter initialEntries={['/workflows/keep']}><Routes><Route path="/workflows/:id" element={<WorkflowBuilder />} /></Routes></MemoryRouter>)
  const first = open()
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Say hello to Amma' } })
  first.unmount()
  open()
  expect((await screen.findByLabelText<HTMLInputElement>('Name')).value).toBe('Say hello to Amma')
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
  expect(await screen.findByDisplayValue('Say hello')).toBeTruthy()
})
