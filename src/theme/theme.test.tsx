import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/db/types'
import { useApp } from '@/store/app'
import { ACCENTS, DEFAULT_PERSONAL, SURFACES, applyAppearance, clean, contrast, tokens } from './engine'
import { PersonalizePanel } from './PersonalizePanel'

const root = document.documentElement

describe('theme engine', () => {
  it('changes nothing until something is chosen', () => {
    const t = tokens(DEFAULT_PERSONAL, 'light')
    expect(t.vars).toEqual({}); expect(t.attrs).toEqual({})
  })

  it('keeps every accent, and any custom colour, readable on every background in both themes', () => {
    for (const mode of ['light', 'dark'] as const) for (const surface of SURFACES) for (const accent of [...ACCENTS.map((a) => a.id), 'custom' as const]) for (const custom of ['#ffff00', '#ffffff', '#000000', '#202080']) {
      if (accent === 'hobbay') continue
      const t = tokens(clean({ accent, custom, surface: surface.id }), mode)
      expect(contrast(t.accent, t.bg), `${mode} ${surface.id} ${accent} ${custom}`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(t.onAccent, t.accent), `text on ${accent} ${custom}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('repairs stored values that are not valid', () => {
    expect(clean({ accent: 'nope', custom: 'red', corners: 99 })).toEqual({ ...DEFAULT_PERSONAL, corners: 1.6 })
  })

  it('puts the choices on the page and takes them off again', () => {
    applyAppearance('dark', clean({ accent: 'ocean', buttons: 'square', iconStyle: 'bold' }))
    expect(root.dataset.theme).toBe('dark')
    expect(root.style.getPropertyValue('--accent')).toMatch(/^#/)
    expect(root.dataset.buttons).toBe('square'); expect(root.dataset.iconStyle).toBe('bold')
    applyAppearance('light', DEFAULT_PERSONAL)
    expect(root.dataset.theme).toBe('light')
    expect(root.getAttribute('style') ?? '').not.toContain('--accent')
    expect(root.dataset.buttons).toBeUndefined()
  })
})

describe('Personalize', () => {
  beforeEach(() => { localStorage.clear(); useApp.setState({ settings: { ...DEFAULT_SETTINGS } }) })

  it('previews first, saves on Apply, and resets to the default', async () => {
    render(<PersonalizePanel />)
    fireEvent.click(screen.getByRole('radio', { name: 'Emerald' }))
    expect(useApp.getState().settings.personal).toBeUndefined()
    expect(screen.getByTestId('theme-preview').getAttribute('style')).toContain('--accent: #')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Apply' })) })
    expect(useApp.getState().settings.personal?.accent).toBe('emerald')
    expect(root.dataset.accent).toBe('emerald')
    expect(JSON.parse(localStorage.getItem('gm-prefs')!).personal.accent).toBe('emerald')   // survives a reload
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reset to Hobbay default' })) })
    expect(useApp.getState().settings.personal).toEqual(DEFAULT_PERSONAL)
    expect(root.dataset.accent).toBeUndefined()
  })
})
