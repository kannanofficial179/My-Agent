import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Canvas } from './Canvas'
import type { Workflow } from '@/db/types'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const w = {
  id: 'w', name: 'Test', trigger: { type: 'manual' },
  steps: [{ id: 's1', action: 'postAssistantMessage', params: {}, label: 'Say hello', dependsOn: [] }],
} as unknown as Workflow

const mount = (selected: string | null, wf = w) => {
  const onChange = vi.fn(), onSelect = vi.fn(), onEdit = vi.fn()
  render(<Canvas w={wf} selected={selected} onSelect={onSelect} onChange={onChange} onDropBlock={() => {}} onEdit={onEdit} />)
  return { onChange, onSelect, onEdit, node: screen.getAllByTestId('node')[1] }
}
// jsdom has no PointerEvent
const pointer = (type: string, target: EventTarget, x: number, pointerType = 'touch') => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: x })
  Object.defineProperty(e, 'pointerType', { value: pointerType })
  act(() => { target.dispatchEvent(e) })
}

it('a finger moving over a node that is not selected scrolls instead of dragging it', () => {
  const { node, onChange } = mount(null)
  pointer('pointerdown', node, 10); pointer('pointermove', window, 90); pointer('pointerup', window, 90)
  expect(onChange).not.toHaveBeenCalled()
  expect(node.className).not.toContain('touch-none')
})

it('a tap selects the node, and a selected node can be dragged by finger', () => {
  const first = mount(null)
  fireEvent.click(first.node)
  expect(first.onSelect).toHaveBeenCalledWith('s1')
  cleanup()
  const { node, onChange } = mount('s1')
  expect(node.className).toContain('touch-none')
  pointer('pointerdown', node, 10); pointer('pointermove', window, 90); pointer('pointerup', window, 90)
  expect(onChange).toHaveBeenCalledTimes(1)
})

it('a mouse still drags a node straight away', () => {
  const { node, onChange } = mount(null)
  pointer('pointerdown', node, 10, 'mouse'); pointer('pointermove', window, 90, 'mouse'); pointer('pointerup', window, 90, 'mouse')
  expect(onChange).toHaveBeenCalledTimes(1)
})

it('a drag the browser cancels is not saved', () => {
  const { node, onChange } = mount('s1')
  pointer('pointerdown', node, 10); pointer('pointermove', window, 90); pointer('pointercancel', window, 90)
  expect(onChange).not.toHaveBeenCalled()
})

it('a selected node offers a way to its settings', () => {
  const { onEdit } = mount('s1')
  fireEvent.click(screen.getByRole('button', { name: /Edit this step/ }))
  expect(onEdit).toHaveBeenCalled()
})

it('a workflow wider than the screen opens zoomed to fit', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(330)
  const wide = { ...w, steps: [{ ...w.steps[0], pos: { x: 260, y: 112 } }] } as Workflow
  mount(null, wide)
  expect(screen.getByTestId('canvas').style.transform).not.toBe('scale(1)')
})
