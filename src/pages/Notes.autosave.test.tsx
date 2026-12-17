import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import Notes from './Notes'
import { usePA } from '@/pa/store'
import { wipeAll } from '@/db/db'

let id = ''
const note = () => usePA.getState().notes.find((n) => n.id === id)
const body = () => screen.getByLabelText('Note body') as HTMLTextAreaElement
const type = (text: string) => fireEvent.change(body(), { target: { value: text } })

beforeEach(async () => {
  await wipeAll()
  usePA.setState({ notes: [] })
  id = (await usePA.getState().addNote({ title: 'List', body: 'milk' })).id
  render(<MemoryRouter initialEntries={[`/notes?id=${id}`]}><Notes /></MemoryRouter>)
  await waitFor(() => expect(body().value).toBe('milk'))
})
afterEach(cleanup)

it('keeps text typed right before pressing Back', async () => {
  type('milk and eggs')
  fireEvent.click(screen.getByLabelText('Back to notes'))
  await waitFor(() => expect(note()?.body).toBe('milk and eggs'))
})

it('keeps text typed right before leaving the page', async () => {
  type('milk and bread')
  cleanup()
  await waitFor(() => expect(note()?.body).toBe('milk and bread'))
})

it('shows an edit made elsewhere while the note is open, and does not undo it', async () => {
  await act(() => usePA.getState().updateNote(id, { body: 'milk, added by the assistant' }))
  await waitFor(() => expect(body().value).toBe('milk, added by the assistant'))
  await act(() => new Promise<void>((r) => setTimeout(r, 600)))
  expect(note()?.body).toBe('milk, added by the assistant')
})

it('deleting a note with unsaved typing does not bring it back', async () => {
  type('milk, never mind')
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
  await waitFor(() => expect(note()).toBeUndefined())
  await act(() => new Promise<void>((r) => setTimeout(r, 600)))
  expect(note()).toBeUndefined()
})

it('still autosaves ordinary typing', async () => {
  type('milk, tea')
  await waitFor(() => expect(note()?.body).toBe('milk, tea'), { timeout: 2000 })
  expect(body().value).toBe('milk, tea')
})

it('keeps paragraphs: every Enter, blank lines and a trailing newline are saved as typed', async () => {
  const text = 'First paragraph.\n\nSecond paragraph.\nThird line.\n'
  type(text)
  await waitFor(() => expect(note()?.body).toBe(text))
  expect(body().value).toBe(text)
})

it('lets the note list shrink to the screen instead of growing with a long line', () => {
  cleanup()
  render(<MemoryRouter initialEntries={['/notes']}><Notes /></MemoryRouter>)
  expect(document.querySelector('.grid')?.className).toMatch(/grid-cols-\[minmax\(0,1fr\)\]/)
})
