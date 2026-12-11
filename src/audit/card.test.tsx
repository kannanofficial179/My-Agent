import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { AuditCard } from '@/agent/ui/AuditCard'
import { closeDb, getDb } from '@/db/db'
import { useApp } from '@/store/app'
import { ALL_GOOD, forgetAudits, runAudit } from './engine'

beforeEach(async () => { await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); forgetAudits(); localStorage.clear(); await useApp.getState().reload() })
afterEach(cleanup)

const show = (id: string) => render(<MemoryRouter><AuditCard id={id} /></MemoryRouter>)

it('shows the all-good state', async () => {
  show((await runAudit()).id)
  expect(screen.getByText(ALL_GOOD)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /execute selected/i })).not.toBeInTheDocument()
})

it('tick, execute, approve', async () => {
  await (await getDb()).put('playlists', { id: 'p', name: 'Road trip', trackIds: ['gone'], favourite: false, createdAt: 1, updatedAt: 1 })
  show((await runAudit()).id)
  const user = userEvent.setup()
  const run = screen.getByRole('button', { name: /execute selected/i })
  expect(run).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Select all' }))
  await user.click(screen.getByRole('button', { name: 'Execute selected (1)' }))
  expect(await screen.findByText('This will change:')).toBeInTheDocument()
  expect((await (await getDb()).get('playlists', 'p'))?.trackIds).toEqual(['gone'])
  await user.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(screen.getByText(/Checked again: resolved/)).toBeInTheDocument())
  expect((await (await getDb()).get('playlists', 'p'))?.trackIds).toEqual([])
  expect(await screen.findByRole('button', { name: /undo last safe change/i })).toBeInTheDocument()
})
