import { create } from 'zustand'
import { getDb } from '@/db/db'
import { DEFAULT_PREFS, type Research, type ResearchPrefs } from './types'

const KEY = 'gm-research'
const read = (): ResearchPrefs => { try { return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ResearchPrefs> | null) } } catch { return DEFAULT_PREFS } }
export const useResearchPrefs = create<{ prefs: ResearchPrefs; set: (p: Partial<ResearchPrefs>) => void }>((set, get) => ({
  prefs: read(),
  set(p) { const prefs = { ...get().prefs, ...p, preferred: (p.preferred ?? get().prefs.preferred).map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 10) }; try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* private mode */ } set({ prefs }) },
}))
export const researchPrefs = () => useResearchPrefs.getState().prefs

export async function saveResearch(r: Research) { await (await getDb()).put('researchHistory', { ...r, sources: r.sources.map(({ text: _t, ...s }) => { void _t; return s }) }) }   // page text is not kept: the links are
export async function listResearch(): Promise<Research[]> { return (await (await getDb()).getAll('researchHistory')).sort((a, b) => b.at - a.at) }
export async function getResearch(id: string) { return (await getDb()).get('researchHistory', id) }
export async function deleteResearch(id: string) { await (await getDb()).delete('researchHistory', id) }
export async function clearResearchHistory() { await (await getDb()).clear('researchHistory') }
