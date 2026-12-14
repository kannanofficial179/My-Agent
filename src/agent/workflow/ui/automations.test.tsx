import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import Workflows from '@/pages/Workflows'
import WorkflowBuilder from '@/pages/WorkflowBuilder'
import { engine } from '../engine'

beforeEach(async () => { localStorage.clear(); engine.stop(); await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); await useApp.getState().reload(); await useApp.getState().patchSettings({ automationsPaused: false }) })
afterEach(cleanup)

const app = (at = '/workflows') => render(
  <MemoryRouter initialEntries={[at]}><Routes><Route path="/workflows" element={<Workflows />} /><Route path="/workflows/:id" element={<WorkflowBuilder />} /></Routes></MemoryRouter>,
)

describe('automations screen', () => {
  it('describe → draft in the builder → edit steps → review → activate → run', async () => {
    const u = userEvent.setup(); app()
    await screen.findByText('No automations yet')
    await u.type(screen.getByLabelText('What should happen?'), 'Every night at 10 PM, ask me to review my day.')
    await u.click(screen.getByRole('button', { name: 'Create draft' }))
    await u.click(await screen.findByRole('link', { name: 'Open in editor' }))
    await u.click(await screen.findByRole('radio', { name: 'List' }))
    expect(await screen.findAllByTestId('builder-step')).toHaveLength(2)
    expect((await engine.list())[0]).toMatchObject({ draft: true, enabled: false })

    await u.click(screen.getByRole('button', { name: 'Add action' }))
    await u.click(screen.getByRole('button', { name: 'Review and activate' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('needs “Message”')            // an empty step blocks activation
    await u.click(screen.getByRole('button', { name: 'Remove step 3' }))
    await u.click(screen.getByRole('button', { name: 'Move step 2 up' }))
    await u.click(screen.getByRole('button', { name: 'Review and activate' }))
    await u.click(await screen.findByRole('button', { name: 'Activate' }))

    const card = await screen.findByTestId('workflow-card')
    const [w] = await engine.list()
    expect(w.enabled).toBe(true); expect(w.steps.map((s) => s.action)).toEqual(['showDailySummary', 'postAssistantMessage'])
    expect(w.steps[1].dependsOn).toEqual([w.steps[0].id])
    expect(card).toHaveTextContent(/Every day at 10:00/)

    await u.click(screen.getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(screen.getAllByTestId('run-card')[0]).toHaveTextContent(/completed/))
    await u.click(screen.getByRole('switch', { name: `Disable ${w.name}` }))
    await waitFor(async () => expect((await engine.list())[0].enabled).toBe(false))
  }, 30_000)
  it('asks for the time on the page itself, and a template only makes a draft', async () => {
    const u = userEvent.setup(); app()
    await u.type(await screen.findByLabelText('What should happen?'), 'Every Sunday evening, analyze my weekly progress and prepare a summary')
    await u.click(screen.getByRole('button', { name: 'Create draft' }))
    await u.type(await screen.findByLabelText('What time should it run?'), '6 PM')
    await u.click(screen.getByRole('button', { name: 'OK' }))
    await u.click(await screen.findByRole('link', { name: 'Open in editor' }))
    await u.click(await screen.findByRole('radio', { name: 'List' }))
    expect(await screen.findAllByTestId('builder-step')).toHaveLength(2)
    cleanup(); app('/workflows?t=templates')
    await u.click(await screen.findByRole('button', { name: 'Use Morning Routine Automation' }))
    await screen.findByTestId('canvas')
    expect((await engine.list()).every((w) => w.draft && !w.enabled)).toBe(true)
  }, 30_000)
  it('pause all is shown and remembered', async () => {
    const { fromTemplate, TEMPLATES } = await import('../templates')
    await engine.save(fromTemplate(TEMPLATES[0]))
    const u = userEvent.setup(); app()
    await u.click(await screen.findByRole('button', { name: 'Pause all' }))
    expect(await screen.findByRole('status')).toHaveTextContent('All automations are paused')
    expect(useApp.getState().settings.automationsPaused).toBe(true)
  })
})
