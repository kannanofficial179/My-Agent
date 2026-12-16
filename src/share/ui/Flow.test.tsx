import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Flow } from './Flow'
import { reset, useShare } from '../manager'

const offer = { id: 'o', kind: 'files' as const, title: 'report.pdf', summary: '1 file', count: 1, totalBytes: 10, parts: [] }

describe('share flow', () => {
  afterEach(() => { cleanup(); reset() })

  it('tells the sender when the other device declined', () => {
    act(() => { useShare.setState({ role: 'send', phase: 'ready', peer: { did: 'p', name: 'Priya' }, staged: { offer, blobs: [] } as never, error: { code: 'declined', message: 'The other device declined.', retryable: true } }) })
    render(<MemoryRouter><Flow onHome={() => {}} /></MemoryRouter>)
    expect(screen.getByRole('alert').textContent).toContain('The other device declined.')
    expect(screen.getByRole('button', { name: 'Send to Priya' })).toBeTruthy()
  })
})
