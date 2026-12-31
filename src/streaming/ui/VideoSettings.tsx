import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Captions, Check, FastForward, Gauge, Keyboard, ListVideo, LockKeyhole, Moon, Repeat, Sparkles } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { cx } from '@/components/ui'
import * as p from '../player'

type Panel = 'speed' | 'captions' | 'translate' | 'size' | 'sleep' | 'skip' | 'keys'
const TITLE: Record<Panel, string> = { speed: 'Playback speed', captions: 'Captions', translate: 'Translate captions', size: 'Caption size', sleep: 'Sleep timer', skip: 'Double-tap to skip', keys: 'Keyboard shortcuts' }
const QUALITY: Record<string, string> = { tiny: '144p', small: '240p', medium: '360p', large: '480p', hd720: '720p', hd1080: '1080p', hd1440: '1440p', hd2160: '4K', hd2880: '5K', highres: '8K' }
const SIZES: [number, string][] = [[-1, 'Small'], [0, 'Normal'], [1, 'Large'], [2, 'Larger'], [3, 'Largest']]
/** Shown first in the long list of languages. */
const NEAR = ['ta', 'en', 'hi', 'te', 'ml', 'kn']
const KEYS: [string, string][] = [['Space or K', 'Play or pause'], ['J / L', 'Skip back or forward'], ['← / →', 'Skip back or forward'], ['< / >', 'Slower or faster'], ['0 – 9', 'Jump to a part of the video'], ['C', 'Captions'], ['M', 'Mute'], ['F', 'Full screen'], ['N / P', 'Next or previous video']]
const row = 'flex min-h-[48px] w-full items-center gap-4 rounded-xl px-3 text-left text-[15px] hover:bg-surface-2'
export const speedName = (r: number) => (r === 1 ? 'Normal' : `${Number(r.toFixed(2))}×`)
const leftOf = (s: p.Sleep | null) => (!s ? 'Off' : s === 'end' ? 'End of video' : `${Math.max(1, Math.ceil((s - Date.now()) / 60_000))} min left`)

const Line = (o: { icon: ReactNode; label: string; note?: string; value: string; on?: boolean; press: () => void }) => <button aria-pressed={o.on} onClick={o.press} className={row}>{o.icon}<span className="min-w-0 flex-1 py-1.5">{o.label}{o.note && <span className="block text-[12.5px] text-muted">{o.note}</span>}</span><span className="max-w-[45%] truncate text-[14px] text-muted">{o.value}</span></button>
const Pick = ({ on, press, children }: { on: boolean; press: () => void; children: ReactNode }) => <button role="radio" aria-checked={on} onClick={press} className={row}><span className="w-5">{on && <Check size={18} />}</span>{children}</button>

/**
 * What the settings button opens: a sheet from the bottom. In full screen only the player's own frame is drawn, so there it opens `inside` it.
 * Everything here really changes the player. The quality is only shown: YouTube chooses it and ignores what an app asks for.
 */
export function VideoSettings({ inside = false, file = false, onLock, onClose }: { inside?: boolean; /** a video that is a file: it has no YouTube captions or quality */ file?: boolean; onLock?: () => void; onClose: () => void }) {
  const s = p.useVideo(useShallow((v) => ({ rate: v.rate, rates: v.rates, captions: v.captions, repeat: v.repeat, autoplay: v.autoplay, skipBy: v.skipBy, sleep: v.sleep, tracks: v.tracks, languages: v.languages, pick: v.pick, size: v.captionSize, quality: v.quality })))
  const [panel, setPanel] = useState<Panel | null>(null), [, again] = useState(0)
  const box = useRef<HTMLDivElement>(null), closing = useRef(onClose); closing.current = onClose
  useEffect(() => { p.readQuality(); box.current?.focus(); const t = setInterval(() => again((n) => n + 1), 5000); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closing.current() }; window.addEventListener('keydown', key); return () => { clearInterval(t); window.removeEventListener('keydown', key) } }, [])
  useEffect(() => { box.current?.scrollTo?.(0, 0) }, [panel])
  const named = (code: string) => s.tracks.find((t) => t.code === code)?.name ?? s.languages.find((t) => t.code === code)?.name ?? code
  const captions = !s.captions ? 'Off' : s.pick ? named(s.pick.code) : 'On', touch = !!window.matchMedia?.('(pointer: coarse)').matches
  const languages = [...NEAR.flatMap((c) => s.languages.filter((l) => l.code === c)), ...s.languages.filter((l) => !NEAR.includes(l.code))]
  const chooseSpeed = (r: number) => p.setRate(Math.round(Math.min(2, Math.max(0.25, r)) * 100) / 100)
  const done = (f: () => void) => () => { f(); onClose() }
  return (
    <div data-video-settings onClick={(e) => { e.stopPropagation(); onClose() }} className={cx('inset-0 flex items-end justify-center bg-black/45', inside ? 'absolute z-20' : 'fixed z-[70]')}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={panel ? TITLE[panel] : 'Video settings'} tabIndex={-1} onClick={(e) => e.stopPropagation()} className="bobo-in m-2 max-h-[calc(100%-16px)] w-full max-w-md overflow-y-auto rounded-3xl border border-line bg-bg p-2 pb-[max(8px,env(safe-area-inset-bottom))] text-ink shadow-lg outline-none">
        <div aria-hidden className="mx-auto mb-1 mt-0.5 h-1 w-9 rounded-full bg-surface-3" />
        {panel && <button onClick={() => setPanel(panel === 'translate' || panel === 'size' ? 'captions' : null)} className={cx(row, 'font-semibold')}><ArrowLeft size={19} />{TITLE[panel]}</button>}
        {panel === 'speed' && <>
          <div className="flex items-center gap-3 px-3 py-2">
            <button aria-label="Slower" onClick={() => chooseSpeed(s.rate - 0.05)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-lg">−</button>
            <input type="range" aria-label="Exact speed" min={0.25} max={2} step={0.05} value={s.rate} onChange={(e) => chooseSpeed(Number(e.target.value))} className="h-6 min-w-0 flex-1 accent-[var(--accent)]" />
            <button aria-label="Faster" onClick={() => chooseSpeed(s.rate + 0.05)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-lg">+</button>
            <output className="w-12 text-right text-[14px] tabular-nums">{Number(s.rate.toFixed(2))}×</output>
          </div>
          <div role="radiogroup" aria-label="Playback speed">{s.rates.map((r) => <Pick key={r} on={s.rate === r} press={done(() => p.setRate(r))}>{speedName(r)}</Pick>)}</div>
          {!file && <p className="px-3 pb-2 pt-1 text-[12.5px] text-muted">Tip: press and hold the picture to play at 2× for as long as you hold.</p>}
        </>}
        {panel === 'captions' && <>
          <div role="radiogroup" aria-label="Captions">
            <Pick on={!s.captions} press={done(() => p.setCaptions(false))}>Off</Pick>
            <Pick on={s.captions && !s.pick} press={() => p.pickCaptions(null)}>On</Pick>
            {s.captions && s.tracks.map((t) => <Pick key={t.code} on={s.pick?.code === t.code && !s.pick.translate} press={done(() => p.pickCaptions({ code: t.code, translate: false }))}>{t.name}</Pick>)}
          </div>
          {s.captions && s.tracks.length > 0 && s.languages.length > 0 && <Line icon={<span className="w-5" />} label="Translate into" value={s.pick?.translate ? named(s.pick.code) : 'Off'} press={() => setPanel('translate')} />}
          {s.captions && <Line icon={<span className="w-5" />} label="Caption size" value={SIZES.find(([n]) => n === s.size)?.[1] ?? ''} press={() => setPanel('size')} />}
          {s.captions && !s.tracks.length && <p role="status" className="px-3 py-2 text-[13px] text-muted">No captions found for this video. If it has just opened, they appear here once it plays.</p>}
        </>}
        {panel === 'translate' && <div role="radiogroup" aria-label="Translate captions">
          <Pick on={!s.pick?.translate} press={done(() => p.pickCaptions(null))}>Don’t translate</Pick>
          {languages.map((l) => <Pick key={l.code} on={!!s.pick?.translate && s.pick.code === l.code} press={done(() => p.pickCaptions({ code: l.code, translate: true }))}>{l.name}</Pick>)}
        </div>}
        {panel === 'size' && <div role="radiogroup" aria-label="Caption size">{SIZES.map(([n, name]) => <Pick key={n} on={s.size === n} press={done(() => p.setCaptionSize(n))}>{name}</Pick>)}</div>}
        {panel === 'sleep' && <div role="radiogroup" aria-label="Sleep timer">
          {s.sleep && <p role="status" className="px-3 pb-1 text-[13px] text-muted">{s.sleep === 'end' ? 'Stops when this video ends.' : `Pauses in ${leftOf(s.sleep).replace(' left', '')}.`}</p>}
          <Pick on={!s.sleep} press={done(() => p.setSleep(null))}>Off</Pick>
          {[10, 15, 20, 30, 45, 60].map((m) => <Pick key={m} on={false} press={done(() => p.setSleep(Date.now() + m * 60_000))}>{m} minutes</Pick>)}
          <Pick on={s.sleep === 'end'} press={done(() => p.setSleep('end'))}>End of video</Pick>
        </div>}
        {panel === 'skip' && <div role="radiogroup" aria-label="Double-tap to skip">{[5, 10, 15, 20, 30, 60].map((n) => <Pick key={n} on={s.skipBy === n} press={done(() => p.setSkipBy(n))}>{n} seconds</Pick>)}</div>}
        {panel === 'keys' && <dl className="px-3 pb-2">{KEYS.map(([k, what]) => <div key={k} className="flex justify-between gap-4 py-1.5 text-[14px]"><dt>{what}</dt><dd className="shrink-0 text-muted">{k}</dd></div>)}</dl>}
        {!panel && <>
          {!file && s.quality && <div className={cx(row, 'hover:!bg-transparent')}><Sparkles size={20} /><span className="min-w-0 flex-1 py-1.5">Quality<span className="block text-[12.5px] text-muted">YouTube picks the best for your connection and screen size</span></span><span className="shrink-0 text-[14px] text-muted">Auto{QUALITY[s.quality] ? ` · ${QUALITY[s.quality]}` : ''}</span></div>}
          <Line icon={<Gauge size={20} />} label="Playback speed" value={speedName(s.rate)} press={() => setPanel('speed')} />
          {!file && <Line icon={<Captions size={20} />} label="Captions" value={captions} press={() => setPanel('captions')} />}
          <Line icon={<Moon size={20} />} label="Sleep timer" value={leftOf(s.sleep)} press={() => setPanel('sleep')} />
          <Line icon={<Repeat size={20} />} label="Loop video" value={s.repeat ? 'On' : 'Off'} on={s.repeat} press={p.toggleRepeat} />
          {!file && <Line icon={<ListVideo size={20} />} label="Autoplay" note="Starts the next video in the queue" value={s.autoplay ? 'On' : 'Off'} on={s.autoplay} press={() => p.setAutoplay(!s.autoplay)} />}
          {!file && <Line icon={<FastForward size={20} />} label="Double-tap to skip" value={`${s.skipBy} seconds`} press={() => setPanel('skip')} />}
          {onLock && <Line icon={<LockKeyhole size={20} />} label="Lock screen" note="Touches do nothing until you unlock" value="" press={done(onLock)} />}
          {!file && !touch && <Line icon={<Keyboard size={20} />} label="Keyboard shortcuts" value="" press={() => setPanel('keys')} />}
        </>}
      </div>
    </div>
  )
}
