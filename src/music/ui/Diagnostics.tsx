import { useState } from 'react'
import { Music } from 'lucide-react'
import * as lib from '@/music/library'
import { diagnose, misses } from '@/music/diagnostics'
import { modeLabel, type Mode } from '@/music/mood'
import { Disclosure, ErrorState, Loading, Section } from '@/settings/kit'

type Data = ReturnType<typeof diagnose> & { history: string[] }
const List = ({ title, items }: { title: string; items: string[] }) => (
  <details className="text-[13px]"><summary className="cursor-pointer py-1.5 font-medium text-ink">{title} ({items.length})</summary><ul className="list-disc pl-5 text-muted">{items.length ? items.slice(0, 50).map((x, i) => <li key={i}>{x}</li>) : <li>None</li>}</ul></details>
)

/** Closed by default: nothing is read or shown until you open it. */
export function MusicDiagnostics() {
  const [d, setD] = useState<Data | null>(null); const [error, setError] = useState('')
  const load = () => {
    setError('')
    void Promise.all([lib.listTracks(), lib.listHistory(30)])
      .then(([all, h]) => setD({ ...diagnose(all), history: h.map((x) => `${new Date(x.at).toLocaleDateString()} · ${x.title}`) }))
      .catch(() => setError('The music library couldn’t be read.'))
  }
  return (
    <Section title="Diagnostics" icon={Music}>
      <Disclosure title="Music recommendation diagnostics" hint="Why Bobo picks what it picks" onOpen={load}>
        {error ? <ErrorState message={error} onRetry={load} /> : !d ? <Loading /> : (
          <div className="space-y-1">
            <p>{d.total} songs · missing artist {d.missing.artist}, movie {d.missing.movie}, genre {d.missing.genre}, language {d.missing.language}. Only files on this device are measured, for tempo and loudness.</p>
            <p>{d.byMood.map((m) => `${m.mood} ${m.count}`).join(' · ')}</p>
            <List title="No mood evidence" items={d.unclassified} />
            <List title="Low confidence" items={d.lowConfidence} />
            <List title="Duplicates" items={d.duplicates} />
            <List title="Your corrections" items={d.corrections} />
            <List title="Recently played" items={d.history} />
            <List title="Requests with no match" items={misses().map((m) => `${new Date(m.at).toLocaleDateString()} · ${modeLabel(m.mode as Mode)} (library of ${m.library})`)} />
          </div>
        )}
      </Disclosure>
    </Section>
  )
}
