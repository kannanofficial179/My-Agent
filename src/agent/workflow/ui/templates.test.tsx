import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import Workflows from '@/pages/Workflows'
import WorkflowBuilder from '@/pages/WorkflowBuilder'
import { ACTIONS } from '../../actions/registry'
import { engine, validateWorkflow } from '../engine'
import { connect, depths, isLinear, layout, removeStep, TRIGGER_NODE } from '../graph'
import { TEMPLATES, TEMPLATE_CATEGORIES, complexity, fromTemplate } from '../templates'
import { BLOCK_GROUPS } from './blocks'

beforeEach(async () => { engine.stop(); await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); await useApp.getState().reload(); await useApp.getState().patchSettings({ automationsPaused: false }); await engine.start({ tickMs: 0 }) })
afterEach(cleanup)

const app = (at: string) => render(
  <MemoryRouter initialEntries={[at]}><Routes>
    <Route path="/workflows" element={<Workflows />} /><Route path="/workflows/:id" element={<WorkflowBuilder />} /><Route path="/workflows/template/:templateId" element={<WorkflowBuilder />} />
  </Routes></MemoryRouter>,
)
const find = (id: string) => TEMPLATES.find((t) => t.id === id)!
const step = (id: string, dependsOn: string[] = []) => ({ id, action: 'postAssistantMessage', params: { text: id }, dependsOn })

describe('template catalogue', () => {
  it('every category has a template and no two templates are the same workflow', () => {
    for (const c of TEMPLATE_CATEGORIES) expect(TEMPLATES.some((t) => t.categories.includes(c)), c).toBe(true)
    expect(new Set(TEMPLATES.map((t) => JSON.stringify([t.trigger, t.steps]))).size).toBe(TEMPLATES.length)
    expect(complexity(find('planner'))).toBe('Advanced')
  })
  it('every toolbox block is backed by a real action or trigger', () => {
    for (const b of BLOCK_GROUPS.flatMap((g) => g.blocks)) {
      if (b.steps) for (const s of b.steps()) expect(ACTIONS[s.action], b.id).toBeTruthy()
      else expect(validateWorkflow({ ...fromTemplate(TEMPLATES[0]), trigger: b.trigger() }), b.id).toEqual([])
    }
  })
})

describe('graph edits', () => {
  const chain = [step('a'), step('b', ['a']), step('c', ['b'])]
  it('refuses loops, and removing a node keeps the flow connected', () => {
    expect(connect(chain, 'c', 'a')).toBeNull()
    expect(connect(chain, 'a', TRIGGER_NODE)).toBeNull()
    expect(removeStep(chain, 'b')[1].dependsOn).toEqual(['a'])
    expect(isLinear(chain)).toBe(true); expect(isLinear(connect(chain, 'a', 'c')!)).toBe(false)
  })
  it('lays branches side by side', () => {
    const forked = [step('a'), step('b', ['a']), step('c', ['a'])]
    expect(depths(forked).get('c')).toBe(2)
    const { pos } = layout(forked, { x: 100, y: 100 })
    expect(pos.get('b')!.y).toBe(pos.get('c')!.y); expect(pos.get('b')!.x).not.toBe(pos.get('c')!.x)
  })
})

describe('branches when they run', () => {
  it('takes one path and continues where the two meet', async () => {
    const when = (op: 'gt' | 'eq') => ({ source: 'state' as const, ref: 'tasks.overdue', op, value: 0 })
    const w = { ...fromTemplate(TEMPLATES[0]), trigger: { type: 'manual' as const }, steps: [
      { ...step('yes'), when: when('gt') }, { ...step('no'), when: when('eq') }, { ...step('then', ['yes', 'no']), join: 'any' as const },
    ] }
    expect((await engine.save(w)).ok).toBe(true)
    await engine.runNow(w.id)
    await waitFor(async () => expect((await engine.runs(w.id))[0].status).toBe('completed'))
    expect((await engine.runs(w.id))[0].steps.map((s) => s.status)).toEqual(['skipped', 'completed', 'completed'])
  })
  it('an AI step without a provider fails and says why', async () => {
    const res = await ACTIONS.aiAssist.run({ task: 'summarise', instruction: 'x' })
    expect(res.message).toMatch(/No AI provider/)
  })
})

describe('templates screen', () => {
  it('searches, filters by category and sorts', async () => {
    const u = userEvent.setup(); app('/workflows?t=templates')
    expect(await screen.findByRole('heading', { name: 'Workflow Templates' })).toBeInTheDocument()
    expect(screen.getAllByTestId('template-card')).toHaveLength(TEMPLATES.length)
    await u.type(screen.getByLabelText('Search templates'), 'night routine')
    expect(screen.getAllByTestId('template-card')[0]).toHaveTextContent('Night Routine')
    await u.clear(screen.getByLabelText('Search templates'))
    await u.click(screen.getByRole('button', { name: /^Learning/ }))
    expect(screen.getAllByTestId('template-card')).toHaveLength(TEMPLATES.filter((t) => t.categories.includes('Learning')).length)
    await u.click(screen.getByRole('button', { name: /^My saved templates/ }))
    expect(screen.getByText('No saved templates yet')).toBeInTheDocument()
  })
  it('preview saves nothing until used; a node can be edited, branched and kept as a template', async () => {
    const u = userEvent.setup(); app('/workflows?t=templates')
    await u.click(await screen.findByRole('button', { name: 'Preview Morning Routine Automation' }))
    await screen.findByTestId('canvas')
    const before = screen.getAllByTestId('node').length
    expect(before).toBe(find('morning').steps.length + 1)
    expect(await engine.list()).toHaveLength(0)

    await u.click(screen.getByRole('button', { name: 'If / else branch' }))
    expect(screen.getAllByTestId('node')).toHaveLength(before + 2)
    expect(within(screen.getByTestId('config-panel')).getByLabelText('Only if')).toHaveValue('tasks.overdue')

    await u.click(screen.getByRole('button', { name: 'Save as template' }))
    await waitFor(() => expect(useApp.getState().settings.savedTemplates).toHaveLength(1))
    await u.click(screen.getByRole('button', { name: 'Use template' }))
    await waitFor(async () => expect(await engine.list()).toHaveLength(1))
    const [w] = await engine.list()
    expect(w).toMatchObject({ draft: true, enabled: false }); expect(w.steps).toHaveLength(before + 1)
  })
  it('connections can be removed and made again without dragging, and nodes moved by keyboard', async () => {
    const u = userEvent.setup()
    const w = { ...fromTemplate(TEMPLATES[0]), trigger: { type: 'manual' as const }, steps: [step('a'), step('b', ['a'])] }
    await engine.save(w); app(`/workflows/${w.id}`)
    await screen.findByTestId('canvas')
    const links = () => screen.getAllByTestId('edge').map((e) => e.getAttribute('data-edge'))
    expect(links()).toEqual([`${TRIGGER_NODE}>a`, 'a>b'])
    fireEvent.click(screen.getAllByTestId('edge')[1].querySelector('[data-hit]')!)
    await u.click(screen.getByRole('button', { name: 'Remove this connection' }))
    expect(links()).toEqual([`${TRIGGER_NODE}>a`, `${TRIGGER_NODE}>b`])
    const [, outA] = screen.getAllByRole('button', { name: /^Connect from / })
    fireEvent.click(outA)
    fireEvent.click(screen.getAllByRole('button', { name: /^Connect into / })[1])
    expect(links()).toEqual([`${TRIGGER_NODE}>a`, 'a>b'])
    fireEvent.keyDown(screen.getAllByTestId('node')[2], { key: 'ArrowRight' })
    await u.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(async () => expect((await engine.get(w.id))!.steps[1].pos).toBeDefined())
  })
})
