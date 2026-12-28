/** Hobbay with the live browser and small local film sites. The film database's answers are written here; real search engines are out of reach. */
import type { Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startCompanion } from '../../../companion/server.mjs'
import { startFilmSites } from './site.mjs'

const q = (id: string) => ({ mainsnak: { datavalue: { value: { id } } } }), s = (value: string) => ({ mainsnak: { datavalue: { value } } }), y = (n: number) => ({ mainsnak: { datavalue: { value: { time: `+${n}-01-01T00:00:00Z` } } } })
const item = (id: string, name: string, about: string, claims: object = {}) => ({ id, labels: { en: { value: name } }, descriptions: { en: { value: about } }, claims })
const DB: Record<string, ReturnType<typeof item>> = { Q1: item('Q1', 'Kite Days', '2012 short film', { P577: [y(2012)], P364: [q('Q1860')], P57: [q('Q50')], P6216: [q('Q19652')], P856: [s('http://library.test/film/kite')] }), Q2: item('Q2', 'City of Gold', '2019 Tamil film', { P577: [y(2019)], P364: [q('Q5885')], P57: [q('Q50')], P6216: [q('Q50423863')], P856: [s('http://upload.test/gold')] }), Q50: item('Q50', 'Asha Raman', 'director'), Q1860: item('Q1860', 'English', 'language'), Q5885: item('Q5885', 'Tamil', 'language') }
export async function filmWorld() {
  const dir = mkdtempSync(join(tmpdir(), 'hobbay-film-e2e-')), site = await startFilmSites(), c = await startCompanion({ port: 0, dir, hosts: site.hosts }), live = c.live as unknown as { safe(u: string): Promise<string> }, safe = live.safe.bind(c.live)
  live.safe = (u) => (/\.test$/.test(new URL(u).hostname) ? safe(u) : Promise.reject(new Error('Only local sites in tests.')))
  return {
    site,
    /** Before the first page is opened. */
    async join(page: Page, origin: string) {
      const link = JSON.stringify({ port: c.port, token: c.issue(origin) }); await page.addInitScript((l) => { localStorage.setItem('gm-live-browser', l) }, link)
      await page.route('https://www.wikidata.org/**', (r) => { const p = new URL(r.request().url()).searchParams, cors = { 'access-control-allow-origin': '*' }; return r.fulfill({ headers: cors, json: p.get('action') === 'query' ? { query: { search: [] } } : p.get('action') === 'wbsearchentities' ? { search: Object.values(DB).filter((e) => e.labels.en.value.toLowerCase() === p.get('search')!.toLowerCase()).map((e) => ({ id: e.id })) } : { entities: Object.fromEntries(p.get('ids')!.split('|').map((i) => [i, DB[i] ?? { id: i }])) } }) })
    },
    async close() { await c.close(); await site.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) },
  }
}
