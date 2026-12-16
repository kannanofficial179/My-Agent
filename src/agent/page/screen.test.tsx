import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleMessage } from '../dialogue'
import { resetContext } from '../context'
import { setNavigator } from '../nav'
import { pageContext } from './context'
import { clearPointing, screenFlow } from './screen'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'

function screen(path: string, html: string) {
  window.location.hash = path
  document.body.innerHTML = `<main id="main">${html}</main>`
}
const ask = (q: string) => screenFlow(q, pageContext())
const settingsHome = `<h1>Settings</h1><button aria-label="Toggle theme"></button><input aria-label="Search settings" /><h2>You</h2>
  <a href="#">Personalize<br></a><a href="#">Notifications</a>`
const tasksPage = `<h1>Tasks</h1><button>New task</button><input aria-label="Search tasks" /><button role="radio">Completed 3</button>`

beforeEach(async () => {
  clearPointing(); await resetContext()
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
})
afterEach(() => { vi.restoreAllMocks(); setNavigator(null); document.body.innerHTML = ''; window.location.hash = '' })

describe('where is it', () => {
  it.each(['where is the theme option in this screen', 'where is theme', 'where is dark mode here', 'intha page la theme enga'])('points to Personalize on the Settings page: %s', async (q) => {
    screen('/settings', settingsHome)
    const r = await ask(q)
    expect(r?.text).toContain('Personalize')
    expect(r?.chips).toEqual(['Show me'])
  })
  it.each([
    ['how do i add a task here', 'New task'],
    ['where is search in this page', 'Search tasks'],
    ['where is completed tasks', 'Completed 3'],
  ])('finds what is on the Tasks page: %s', async (q, label) => {
    screen('/tasks', tasksPage)
    expect((await ask(q))?.text).toContain(`“${label}”`)
  })
  it('says which page has it when this one does not', async () => {
    screen('/tasks', tasksPage)
    const r = await ask('where is the theme option')
    expect(r?.text).toContain('Settings → Personalize')
    expect(r?.chips).toEqual(['Take me there'])
  })
  it('admits it when the thing is nowhere', async () => {
    screen('/tasks', tasksPage)
    expect((await ask('where is hologram here'))?.text).toContain('I can’t see “hologram” on this screen')
  })
  it.each(['where is paris', 'where is the eiffel tower', 'add task buy milk', 'play this song', 'show me'])('leaves alone: %s', async (q) => {
    screen('/tasks', tasksPage)
    expect(await ask(q)).toBeNull()
  })
})

describe('what is this page', () => {
  it.each(['what is this page', 'which page am i in', 'what can i do here', 'explain this screen', 'what is the current page', 'idhu enna page'])('%s', async (q) => {
    screen('/tasks', tasksPage)
    const r = await ask(q)
    expect(r?.text).toContain('You’re on Tasks')
    expect(r?.text).toContain('New task')
  })
  it('names the settings section that is open', async () => {
    screen('/settings?s=appearance', '<h1>Personalize</h1>')
    expect((await ask('what is this page'))?.text).toContain('Settings → Personalize')
  })
})

describe('pointing', () => {
  it('Show me closes the chat and highlights the element', async () => {
    screen('/tasks', tasksPage)
    const closed = vi.fn(); window.addEventListener('close-assistant', closed)
    await ask('where is search in this page')
    await ask('Show me')
    expect(closed).toHaveBeenCalled()
    expect(document.querySelector('[data-bobo-points]')?.getAttribute('aria-label')).toBe('Search tasks')
    window.removeEventListener('close-assistant', closed)
  })
  it('Take me there opens the page that has it', async () => {
    screen('/tasks', tasksPage)
    setNavigator((to) => { window.location.hash = to })
    await ask('where is the theme option')
    await ask('Take me there')
    expect(window.location.hash).toBe('#/settings?s=appearance')
  })
})

describe('asking where something is changes nothing', () => {
  it('does not switch to dark mode', async () => {
    screen('/settings', settingsHome)
    const before = useApp.getState().settings.theme
    const r = await handleMessage('where is dark mode here')
    expect(r.text).toContain('Personalize')
    expect(useApp.getState().settings.theme).toBe(before)
  })
  it('does not create a note called “Button”', async () => {
    screen('/notes', '<h1>Notes</h1><button>New note</button>')
    await usePA.getState().load()
    const before = usePA.getState().notes.length
    const r = await handleMessage('where is the new note button')
    expect(r.text).toContain('“New note”')
    expect(usePA.getState().notes).toHaveLength(before)
  })
})
