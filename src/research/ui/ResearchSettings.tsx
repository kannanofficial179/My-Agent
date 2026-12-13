import { useState } from 'react'
import { Card, Segmented } from '@/components/ui'
import { useResearchPrefs } from '../prefs'

export function ResearchSettings() {
  const { prefs, set } = useResearchPrefs(); const [sites, setSites] = useState(prefs.preferred.join(', '))
  return (
    <Card className="space-y-4 p-5"><div><h3 className="text-[17px] font-semibold">Web research for Bobo</h3><p className="mt-0.5 text-sm text-muted">Bobo can look things up on the web and answer with sources. Off by default; when on, only your question’s words are sent to the search service.</p></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.enabled} onChange={(e) => set({ enabled: e.target.checked })} />Allow web research (sends your search words to the search service)</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.recent} onChange={(e) => set({ recent: e.target.checked })} />Prefer recent sources</label>
      <div className="space-y-1.5"><div className="text-[13px] text-muted">Depth</div><Segmented label="Depth" value={prefs.depth} onChange={(depth) => set({ depth })} options={[{ value: 'quick', label: 'Quick' }, { value: 'standard', label: 'Standard' }, { value: 'deep', label: 'Deep' }]} /></div>
      <div className="space-y-1.5"><div className="text-[13px] text-muted">Safe search</div><Segmented label="Safe search" value={prefs.safe} onChange={(safe) => set({ safe })} options={[{ value: 'off', label: 'Off' }, { value: 'moderate', label: 'Moderate' }, { value: 'strict', label: 'Strict' }]} /></div>
      <label className="block text-[13px] text-muted">Language code<input value={prefs.language} onChange={(e) => set({ language: e.target.value.slice(0, 5) })} className="mt-1 block h-10 w-24 rounded-xl border border-line bg-surface-2 px-3 text-sm text-ink" /></label>
      <label className="block text-[13px] text-muted">Preferred sites (comma separated)<input value={sites} onChange={(e) => setSites(e.target.value)} onBlur={() => set({ preferred: sites.split(',') })} placeholder="who.int, nih.gov" className="mt-1 block h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm text-ink" /></label>
    </Card>
  )
}
