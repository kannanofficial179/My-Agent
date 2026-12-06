import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Crown, Cpu, WifiOff, ShieldCheck, Brain, Puzzle, LineChart, HardDriveDownload } from 'lucide-react'
import { useApp } from '@/store/app'
import { Button, Card } from '@/components/ui'

const COLORS = ['#8a6d3b', '#5b8667', '#6b7f99', '#a1676a', '#7c6f8f', '#3a3b3f']

const FEATURES = [
  { icon: Cpu, title: 'Stockfish, on your device', text: 'Eight difficulty levels and six personalities. The engine runs locally in WebAssembly.' },
  { icon: WifiOff, title: 'Works fully offline', text: 'After the first load everything is cached — play, puzzles, coaching and analysis need no internet.' },
  { icon: LineChart, title: 'Engine-grounded analysis', text: 'Every evaluation and move label comes from real engine search, never invented.' },
  { icon: Puzzle, title: 'Verified puzzles', text: 'Each puzzle was checked by deep engine search for a forced, legal solution.' },
  { icon: Brain, title: 'Brain training', text: 'Visualisation, calculation, memory and decision drills built from real positions.' },
  { icon: ShieldCheck, title: 'Your data stays yours', text: 'Saved in your browser’s IndexedDB. Export or restore a backup any time.' },
]

export default function Welcome() {
  const { profile, createProfile } = useApp()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[0])
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    await createProfile(name || 'Player', color)
    nav('/')
  }

  return (
    <div className="mx-auto flex min-h-full max-w-6xl flex-col gap-12 px-5 py-10 lg:py-16">
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="grid items-center gap-10 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <div className="mb-6 flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-ink text-bg"><Crown size={22} /></div>
            <div className="text-sm font-medium text-accent">Offline chess academy</div>
          </div>
          <h1 className="font-semibold tracking-tight text-5xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">Think deeper.<br /><span className="gold-text">Play like a grandmaster.</span></h1>
          <p className="mt-5 max-w-xl text-lg text-muted">A complete chess academy that lives on your device: a Stockfish opponent, a rules-based coach, verified puzzles, openings, lessons and game analysis — with no account and no server.</p>
          {profile && <div className="mt-6"><Button variant="primary" onClick={() => nav('/')}>Back to dashboard</Button></div>}
        </div>
        {!profile && (
          <Card className="glass p-6">
            <h2 className="font-semibold tracking-tight text-2xl">Create your local profile</h2>
            <p className="mt-1 text-sm text-muted">No email, no password. It is stored only in this browser.</p>
            <form onSubmit={submit} className="mt-5 space-y-5">
              <label className="block text-sm">
                <span className="text-muted">Your name</span>
                <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Player" className="mt-1.5 h-11 w-full rounded-xl border border-line bg-surface-2 px-4 outline-none focus:border-accent" />
              </label>
              <fieldset>
                <legend className="text-sm text-muted">Accent colour</legend>
                <div className="mt-2 flex gap-2">
                  {COLORS.map((c) => (
                    <button type="button" key={c} onClick={() => setColor(c)} aria-label={`Colour ${c}`} aria-pressed={c === color} className="h-9 w-9 rounded-full ring-offset-2 ring-offset-surface transition" style={{ background: c, boxShadow: c === color ? `0 0 0 2px var(--ink)` : undefined }} />
                  ))}
                </div>
              </fieldset>
              <Button type="submit" variant="gold" size="lg" className="w-full" disabled={busy}>Start learning</Button>
              <p className="flex items-center gap-2 text-xs text-muted"><HardDriveDownload size={14} />Already have a backup? Restore it from Settings after creating a profile.</p>
            </form>
          </Card>
        )}
      </motion.div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, text }, i) => (
          <motion.div key={title} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 * i }}>
            <Card className="h-full"><Icon className="mb-3 text-accent" size={22} /><div className="font-medium">{title}</div><p className="mt-1 text-sm text-muted">{text}</p></Card>
          </motion.div>
        ))}
      </div>
    </div>
  )
}
