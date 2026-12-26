import { describe, expect, it } from 'vitest'
import { parseBrowser } from '../bobo/intent'
import { entriesOf, sizeOf, study } from './study'
import type { Look } from './types'
const look = (o: Partial<Look>): Look => ({ url: 'https://a.test/', title: '', snap: '', elements: [], blocks: [], links: [], forms: [], tables: [], images: [], contacts: [], scroll: { y: 0, height: 0, view: 0 }, ...o })
describe('going through a list', () => {
  it('reads cards by their code, labels and title', () => {
    const e = entriesOf(look({ elements: ['EPP · RMG SUBMITTED INN-00731 Duplicate (48% INN-00732) machine down time reduce', 'EPP · PROCESS SUBMITTED INN-00736 AI-Powered Pallets', 'FEED SUBMITTED INN-00001 New feed', 'EPP · HR & ADMIN DRAFT INN-00002 Bus'].map((name, ref) => ({ ref, role: 'link', name, box: [0, 0, 1, 1], on: true, href: `https://a.test/ideas/${ref}` })) }))
    expect(e.map((x) => x.title)).toEqual(['machine down time reduce', 'AI-Powered Pallets', 'New feed', 'Bus']); expect(e[0].labels).toEqual(['EPP', 'RMG']); expect(e[3].labels).toEqual(['EPP', 'HR & ADMIN']); expect(study(e).groups).toContainEqual({ name: 'Status', of: [['SUBMITTED', 3], ['DRAFT', 1]] })
  })
  it('copes with bare numbers and nothing but them in titles', () => { const s = study(['Line 1200 pump', 'Line 1200 pumps', '2026', '100 200', 'Fan 100 200'].map((title) => ({ title, facts: {}, labels: [] }))); expect(s.count).toBe(5); expect(s.repeats).toEqual([['Line 1200 pump', 'Line 1200 pumps']]) })
  it('knows how many there are', () => expect(sizeOf(look({ blocks: [{ text: 'Showing 1–25 of 1,736 ideas' }], elements: [{ ref: 0, role: 'button', name: 'Page 30', box: [], on: true }] }))).toEqual({ total: 1736, pages: 30 }))
  it('hears it in ordinary, hurried words, and leaves other requests alone', () => {
    const p = (t: string) => { const r = parseBrowser(t, { browsing: true, paused: false, here: true }); return r?.kind === 'steps' ? r.steps[0] : null }
    expect(p('analyse the ideas')).toEqual({ do: 'study', what: 'ideas' }); expect(p('innovation hub page annayis the ideas and etc.....')).toEqual({ do: 'study', what: 'ideas', from: 'innovation hub' }); expect(p('open innovation hub page and analyze all the ideas')).toEqual({ do: 'study', what: 'ideas', from: 'innovation hub' }); expect(p('analyse this page')?.do).not.toBe('study'); expect(p('analyse the full website')?.do).toBe('site'); expect(p('analyse my notes')?.do).not.toBe('study')
  })
})
