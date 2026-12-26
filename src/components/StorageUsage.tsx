import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader } from '@/components/Loader'
import { HardDrive, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui'
import { breakdown, bytes, storageUsage, type Usage } from '@/lib/storageUsage'
import { postersSaved, savePosters } from '@/music/posters'
import { useApp } from '@/store/app'
import { Action, Actions, Confirm, ErrorState, Loading, Row, Section } from '@/settings/kit'

const percent = (x: number) => (x > 0 && x < 0.001 ? '<0.1%' : `${(x * 100).toFixed(1)}%`)
const SHADES = [100, 78, 60, 46, 34, 26, 20, 15]
const shade = (i: number) => `color-mix(in srgb, var(--accent) ${SHADES[Math.min(i, SHADES.length - 1)]}%, var(--surface-3))`
const VOICE = 'Bobo’s voice model'

/** Settings → Your data: how much space is used, how much is left, and by what. Every figure is read from this device. */
export function StorageUsage() {
  const notify = useApp((s) => s.notify)
  const [usage, setUsage] = useState<Usage | null>(null); const [error, setError] = useState(''); const [measuring, setMeasuring] = useState(true)
  const [covers, setCovers] = useState<{ saved: number; total: number; saving: boolean } | null>(null)
  const [clear, setClear] = useState(false)
  const run = useRef(0)   // only the newest measurement may write to the screen

  const load = useCallback(async () => {
    const mine = ++run.current; const live = () => mine === run.current
    setError(''); setMeasuring(true)
    try {
      const first = await storageUsage()
      if (!live()) return
      setUsage(first)
    } catch (e) { if (live()) setError(e instanceof Error ? e.message : 'Storage could not be read.'); return }
    finally { if (live()) setMeasuring(false) }
    // opening this screen finishes saving any covers still missing, then measures again; a failure here keeps the figures above
    try {
      const before = await postersSaved()
      if (!live()) return
      setCovers({ ...before, saving: before.saved < before.total })
      await savePosters()
      const after = await postersSaved()
      if (!live()) return
      setCovers({ ...after, saving: false })
      if (after.saved !== before.saved) { const again = await storageUsage(); if (live()) setUsage(again) }
    } catch { if (live()) setCovers((c) => c && { ...c, saving: false }) }
  }, [])
  useEffect(() => { void load(); return () => { run.current++ } }, [load])

  const b = usage && breakdown(usage)
  const voice = usage?.parts.find((p) => p.name === VOICE)
  return (
    <>
      <Section title="Storage" icon={HardDrive} footer="“Allowed” is the limit this browser gives the app, not your device’s free disk space. Used, Available and Allowed come from the browser; the sizes by category are measured from what is stored, so the disk may pack it a little differently.">
        {error && <ErrorState message={error} onRetry={() => void load()} />}
        {!usage && !error && <Loading label="Measuring…" />}
        {usage && b && <div className="set-in divide-y divide-line">
          <div className="py-4">
            <dl className="grid grid-cols-3 gap-2 text-center">
              {([['Used', bytes(b.total)], ['Available', b.free === undefined ? 'Not reported' : bytes(b.free)], ['Allowed', usage.allowed === undefined ? 'Not reported' : bytes(usage.allowed)]] as const).map(([label, value]) => (
                <div key={label} className="min-w-0"><dt className="text-[11.5px] uppercase tracking-wide text-muted">{label}</dt><dd className="mt-0.5 break-words text-[17px] font-semibold tabular-nums">{value}</dd></div>
              ))}
            </dl>
            <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              {b.rows.map((r, i) => <div key={r.name} className="h-full transition-[width] duration-700 ease-out" style={{ width: `${r.share * 100}%`, background: shade(i) }} />)}
            </div>
          </div>
          <ul className="divide-y divide-line">
            {b.rows.map((r, i) => (
              <li key={r.name} className="flex items-baseline gap-2.5 py-2.5 text-[13.5px]">
                <span aria-hidden className="size-2.5 shrink-0 translate-y-px rounded-full" style={{ background: shade(i) }} />
                <span className="min-w-0 flex-1">{r.name}{r.items > 0 && <span className="text-muted"> · {r.items.toLocaleString()}</span>}</span>
                <span className="shrink-0 tabular-nums">{bytes(r.bytes)} <span className="text-muted">· {percent(r.share)}</span></span>
              </li>
            ))}
          </ul>
        </div>}
        {covers && <p role="status" className="py-3 text-[12.5px] text-muted">{!covers.total ? 'No playlist has a poster yet. Posters are found when Music opens with Web Fetch on.' : `${covers.saved} of ${covers.total} poster pictures are saved on this device${covers.saving ? ' · saving the rest…' : covers.saved < covers.total ? '. The rest couldn’t be downloaded just now.' : '.'}`}</p>}
        <Actions><Button className="set-btn" disabled={measuring} aria-busy={measuring} icon={measuring ? <Loader size={16} /> : <RefreshCw size={15} />} onClick={() => void load()}>{measuring ? 'Measuring…' : 'Measure again'}</Button></Actions>
      </Section>

      <Section title="Free up space" icon={Sparkles} description="Only removes things the app can download again. Your notes, music, games and settings are never touched here.">
        <Row label="Downloaded voice model" desc={voice ? `${bytes(voice.bytes)}. Downloaded again the next time “Listen for Bobo” needs it.` : 'Not downloaded, so there is nothing to remove.'}>
          <Action disabled={!voice} onRun={() => setClear(true)}>Remove…</Action>
        </Row>
      </Section>
      <Confirm open={clear} title="Remove the voice model?" confirmLabel="Remove" onClose={() => setClear(false)}
        onConfirm={async () => { await caches.delete('bobo-voice'); notify({ title: 'Voice model removed', kind: 'success' }); await load() }}>
        Frees {voice ? bytes(voice.bytes) : 'the space it uses'}. Hands-free “Bobo” has to download it again, which needs the internet.
      </Confirm>
    </>
  )
}
