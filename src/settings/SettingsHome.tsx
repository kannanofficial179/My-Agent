import { useState } from 'react'
import { useStore } from 'zustand'
import { Search } from 'lucide-react'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { sysNotifyState } from '@/lib/sysNotify'
import { updater } from '@/update/updater'
import { EmptyState, NavRow, Section, fieldClass } from './kit'
import { GROUPS, SECTIONS, searchSettings, type SectionId } from './sections'

export function SettingsHome() {
  const [q, setQ] = useState('')
  const s = useApp((x) => x.settings)
  const user = useAuth((a) => a.user)
  const phase = useStore(updater.store, (u) => u.phase)
  const status: Partial<Record<SectionId, string>> = {
    appearance: s.theme === 'system' ? 'System' : s.theme === 'dark' ? 'Dark' : 'Light',
    notifications: { granted: 'Allowed', denied: 'Blocked', default: 'Off', unsupported: 'Unsupported' }[sysNotifyState()],
    account: user ? 'Signed in' : 'Not signed in',
    modules: s.streamingEnabled ? 'On' : 'Off',
    about: phase === 'available' || phase === 'ready' ? 'Update available' : undefined,
  }
  const hits = q.trim() ? searchSettings(q) : null
  return (
    <div className="space-y-6">
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" aria-label="Search settings" placeholder="Search settings" value={q} onChange={(e) => setQ(e.target.value)} className={`${fieldClass} !pl-10`} />
      </div>
      {hits ? (
        <nav aria-label="Search results" className="card divide-y divide-line px-4">
          {hits.length ? hits.map((h) => <NavRow key={`${h.section.id}-${h.name}`} to={`/settings?s=${h.section.id}`} icon={h.section.icon} label={h.name} desc={h.section.label} />) : <EmptyState>No setting matches “{q.trim()}”.</EmptyState>}
        </nav>
      ) : (
        <nav aria-label="Settings sections" className="space-y-6">
          {GROUPS.map((g) => (
            <Section key={g.title} title={g.title}>
              {g.ids.map((id) => { const x = SECTIONS.find((y) => y.id === id)!; return <NavRow key={id} to={`/settings?s=${id}`} icon={x.icon} label={x.label} desc={x.hint} status={status[id]} /> })}
            </Section>
          ))}
        </nav>
      )}
    </div>
  )
}
