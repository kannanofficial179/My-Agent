import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import LegalPage from './LegalPage'
import { AboutCard, DeveloperCredit, APP_VERSION_LABEL } from '@/components/AboutCard'

describe('developer credit in About', () => {
  it('shows the credit exactly as specified and the legal links', () => {
    render(<><DeveloperCredit /><AboutCard /></>)
    const c = screen.getByTestId('developer-credit')
    expect(c.textContent).toContain('Developed with care by'); expect(c.textContent).toContain('Kannan.C')
    expect(c.textContent).toContain('Hobbay · Version 18.07'); expect(APP_VERSION_LABEL).toBe('18.07')
    expect(c.textContent).toContain('© 2026 Hobbay. All rights reserved.'); expect(c.textContent).toContain('Hobbay – Personal AI Assistant')
    expect(c.querySelector('img')?.getAttribute('alt')).toBe('Hobbay app icon')
    expect(screen.getByRole('link', { name: /Privacy Policy/ }).getAttribute('href')).toBe('#/privacy')
    expect(screen.getByRole('link', { name: /Terms of Service/ }).getAttribute('href')).toBe('#/terms')
    expect(screen.getByRole('button', { name: /About Hobbay/ })).toBeTruthy(); expect(screen.getByText('Open-source licences')).toBeTruthy()
    expect(c.textContent).not.toMatch(/@|mailto|phone/i)   // no developer contact details
  })
})
describe('legal pages', () => {
  it('the privacy policy says what is local, what is sent, and does not overclaim', () => {
    render(<LegalPage kind="privacy" />)
    expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeTruthy(); expect(screen.getByText(/no advertising, no analytics/)).toBeTruthy(); expect(screen.getByText(/does not by itself erase/)).toBeTruthy()
  })
  it('the terms carry the copyright notice and prohibit scraping', () => {
    render(<LegalPage kind="terms" />)
    expect(screen.getByRole('heading', { name: 'Terms of Service' })).toBeTruthy(); expect(screen.getAllByText(/Copyright © 2026 Hobbay/).length).toBeGreaterThan(0); expect(screen.getByText(/scrape or bulk-extract/)).toBeTruthy()
  })
})
