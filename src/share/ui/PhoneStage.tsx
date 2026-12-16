import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Check, Nfc as NfcIcon, TriangleAlert } from 'lucide-react'
import { cx } from '@/components/ui'

/**
 * Two phones facing each other, tops towards the middle. Every mode is a real event:
 *  searching    — a code is waiting; only this phone exists, the other is a dashed outline (no device has answered)
 *  found        — a valid code named a device; it appears
 *  linking      — the connection is being negotiated; the phones approach
 *  connected    — a data channel is open and the peer said who it is
 *  transferring — chunks are moving; the beam's flow follows verified progress
 *  done         — the other device reported it verified everything
 *  error        — something failed
 * Motion uses transform and opacity only, stops when the page is hidden, and is replaced by still states under reduced motion.
 */
export type StageMode = 'idle' | 'searching' | 'found' | 'linking' | 'connected' | 'transferring' | 'done' | 'error'
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '·'
const spring = { type: 'spring', stiffness: 120, damping: 18, mass: 1 } as const

function useHidden() {
  const [h, setH] = useState(typeof document !== 'undefined' && document.hidden)
  useEffect(() => { const f = () => setH(document.hidden); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f) }, [])
  return h
}

/** A phone drawn upright (66×132): titanium-style frame, glass screen, island, side keys and a soft reflection. */
function Phone({ name, tone, ghost, lit }: { name: string; tone?: 'bad'; ghost?: boolean; lit?: boolean }) {
  if (ghost) return <div className="h-[132px] w-[66px] rounded-[16px] border-2 border-dashed border-ink/15 bg-white/20" />
  return (
    <div className={cx('relative h-[132px] w-[66px] rounded-[16px] p-[3px] shadow-[0_18px_30px_-12px_rgba(70,52,20,.45),0_2px_0_rgba(255,255,255,.7)_inset]', 'bg-gradient-to-b from-[#f3efe6] via-[#d9d2c1] to-[#bdb5a2]')}>
      <span aria-hidden className="absolute -left-[2px] top-[28px] h-4 w-[2px] rounded-l bg-[#b9b09b]" /><span aria-hidden className="absolute -right-[2px] top-[40px] h-8 w-[2px] rounded-r bg-[#b9b09b]" />
      <div className={cx('relative grid h-full w-full place-items-center overflow-hidden rounded-[13px] bg-gradient-to-br transition-colors duration-700', tone === 'bad' ? 'from-[#f6e3df] to-[#ecc9c3]' : lit ? 'from-[#fff6df] to-[#ecd9a8]' : 'from-[#fbf8f0] to-[#eee6d2]')}>
        <span aria-hidden className="absolute left-1/2 top-1.5 h-[7px] w-[22px] -translate-x-1/2 rounded-full bg-[#1d1d1f]" />
        <span className={cx('grid h-9 w-9 place-items-center rounded-full text-[12px] font-semibold text-white shadow-sm', tone === 'bad' ? 'bg-bad' : 'bg-gradient-to-br from-gold to-accent')}>{initials(name)}</span>
        <span aria-hidden className="pointer-events-none absolute -left-4 -top-6 h-24 w-12 rotate-[24deg] bg-gradient-to-b from-white/70 to-transparent opacity-70" />
      </div>
    </div>
  )
}

/** A laptop in the same materials: aluminium lid, glass display, thin base. */
function Laptop({ name, tone, lit, ghost }: { name: string; tone?: 'bad'; lit?: boolean; ghost?: boolean }) {
  if (ghost) return <div className="w-[116px]"><div className="h-[74px] rounded-[9px] border-2 border-dashed border-ink/15 bg-white/20" /><div className="mx-auto mt-1 h-[5px] w-[132px] -translate-x-2 rounded-b-xl border-2 border-dashed border-ink/10" /></div>
  return (
    <div className="w-[116px]">
      <div className="h-[74px] rounded-t-[9px] bg-gradient-to-b from-[#f3efe6] via-[#d9d2c1] to-[#c4bca8] p-[3px] shadow-[0_14px_26px_-12px_rgba(70,52,20,.45)]">
        <div className={cx('relative grid h-full w-full place-items-center overflow-hidden rounded-[7px] bg-gradient-to-br transition-colors duration-700', tone === 'bad' ? 'from-[#f6e3df] to-[#ecc9c3]' : lit ? 'from-[#fff6df] to-[#ecd9a8]' : 'from-[#fbf8f0] to-[#eee6d2]')}>
          <span aria-hidden className="absolute left-1/2 top-[3px] h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#1d1d1f]/70" />
          <span className={cx('grid h-9 w-9 place-items-center rounded-full text-[12px] font-semibold text-white', tone === 'bad' ? 'bg-bad' : 'bg-gradient-to-br from-gold to-accent')}>{initials(name)}</span>
          <span aria-hidden className="pointer-events-none absolute -left-4 -top-6 h-24 w-14 rotate-[24deg] bg-gradient-to-b from-white/70 to-transparent opacity-70" />
        </div>
      </div>
      <div className="relative mx-auto h-[6px] w-[134px] -translate-x-[9px] rounded-b-[10px] bg-gradient-to-b from-[#dcd5c4] to-[#b8b09b] shadow-[0_6px_10px_-4px_rgba(70,52,20,.4)]"><span aria-hidden className="absolute left-1/2 top-0 h-[2px] w-12 -translate-x-1/2 rounded-b bg-[#a39b85]" /></div>
    </div>
  )
}
const Device = ({ kind, ...p }: { kind: 'phone' | 'laptop'; name: string; tone?: 'bad'; lit?: boolean; ghost?: boolean }) => (kind === 'laptop' ? <Laptop {...p} /> : <Phone {...p} />)

export function PhoneStage({ mode, progress = 0, you, peer, direction = 'send', nfc, youKind = 'phone', peerKind }: { mode: StageMode; progress?: number; you: string; peer?: string | null; direction?: 'send' | 'receive'; nfc?: { ok: boolean; text: string }; youKind?: 'phone' | 'laptop'; peerKind?: 'phone' | 'laptop' | null }) {
  const calm = !!useReducedMotion(); const hidden = useHidden(); const still = calm || hidden
  const near = mode === 'linking' ? 14 : mode === 'connected' || mode === 'transferring' || mode === 'done' ? 28 : 0
  const peerHere = mode !== 'idle' && mode !== 'searching' && !(mode === 'error' && !peer)
  const joined = mode === 'connected' || mode === 'transferring' || mode === 'done'
  const beamColor = mode === 'done' ? 'var(--good)' : 'var(--gold)'
  const rate = Math.max(0.8, 2.2 - progress * 1.2)
  const label = { idle: 'Ready', searching: 'Looking for nearby devices', found: `Nearby device found: ${peer ?? ''}`, linking: 'Connecting', connected: `Connected to ${peer ?? 'the other device'}`, transferring: `Transferring, ${Math.round(progress * 100)} percent verified`, done: 'Delivered and verified', error: 'Something went wrong' }[mode]
  return (
    <div role="img" aria-label={label} className="relative mx-auto w-full max-w-[460px] overflow-hidden rounded-[32px] border border-white/60 bg-[radial-gradient(100%_80%_at_50%_0%,#fffdf8,#f3ecdc_70%,#ece3cd)] shadow-[0_24px_60px_-28px_rgba(90,68,26,.45)]">
      {nfc && <div className={cx('absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur', nfc.ok ? 'bg-gold/15 text-accent' : 'bg-black/5 text-[#6f6655]')}><NfcIcon size={12} />{nfc.text}</div>}
      <div className="relative flex h-[210px] items-center justify-between px-3 sm:px-6">
        {/* ambient light */}
        <motion.span aria-hidden className="absolute left-0 top-1/2 h-44 w-44 -translate-x-1/4 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(201,168,98,.45),transparent_68%)]" animate={{ opacity: joined ? 0.95 : 0.55 }} transition={{ duration: 0.8 }} />
        {peerHere && <motion.span aria-hidden className="absolute right-0 top-1/2 h-44 w-44 -translate-y-1/2 translate-x-1/4 rounded-full bg-[radial-gradient(circle,rgba(201,168,98,.4),transparent_68%)]" initial={{ opacity: 0 }} animate={{ opacity: joined ? 0.95 : 0.5 }} transition={{ duration: 0.8 }} />}

        {/* proximity waves: from this phone while searching; from both once there are two */}
        {!still && (mode === 'searching' || mode === 'found' || mode === 'linking') && [0, 1, 2].map((i) => (
          <motion.span key={`l${i}`} aria-hidden className="absolute left-[calc(0.75rem+132px)] top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-gold/60 sm:left-[calc(1.5rem+132px)]" initial={{ scale: 0.3, opacity: 0.8 }} animate={{ scale: 2.6, opacity: 0 }} transition={{ duration: 2.8, repeat: Infinity, delay: i * 0.9, ease: 'easeOut' }} />
        ))}
        {!still && peerHere && (mode === 'found' || mode === 'linking') && [0, 1, 2].map((i) => (
          <motion.span key={`r${i}`} aria-hidden className="absolute right-[calc(0.75rem+132px)] top-1/2 h-24 w-24 -translate-y-1/2 translate-x-1/2 rounded-full border border-gold/60 sm:right-[calc(1.5rem+132px)]" initial={{ scale: 0.3, opacity: 0.8 }} animate={{ scale: 2.6, opacity: 0 }} transition={{ duration: 2.8, repeat: Infinity, delay: i * 0.9 + 0.45, ease: 'easeOut' }} />
        ))}
        {still && mode === 'searching' && <span aria-hidden className="absolute left-[calc(0.75rem+132px)] top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-gold/40 sm:left-[calc(1.5rem+132px)]" />}

        {/* beam between the two top edges */}
        <div aria-hidden className="pointer-events-none absolute inset-x-[calc(0.75rem+132px)] top-1/2 h-8 -translate-y-1/2 sm:inset-x-[calc(1.5rem+132px)]">
          {joined && <motion.span className="absolute inset-x-0 top-1/2 h-[3px] origin-center -translate-y-1/2 rounded-full" style={{ background: `linear-gradient(90deg, transparent, ${beamColor}, transparent)`, boxShadow: `0 0 18px ${beamColor}` }} initial={{ scaleX: 0, opacity: 0 }} animate={{ scaleX: 1, opacity: 1 }} transition={still ? { duration: 0 } : { duration: 0.8, ease: 'easeOut' }} />}
          {mode === 'transferring' && !still && [0, 1, 2, 3].map((i) => (
            <motion.span key={i} className="absolute top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-gradient-to-br from-gold to-accent shadow-[0_0_10px_var(--gold)]" initial={{ left: direction === 'send' ? '0%' : '100%', opacity: 0 }} animate={{ left: direction === 'send' ? '100%' : '0%', opacity: [0, 1, 1, 0] }} transition={{ duration: rate, repeat: Infinity, delay: (i * rate) / 4, ease: 'linear' }} />
          ))}
          {mode === 'transferring' && still && <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[13px] font-semibold tabular-nums text-accent">{Math.round(progress * 100)}%</span>}
          {mode === 'done' && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={still ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 14 }} className="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-good text-white shadow-[0_8px_22px_-6px_var(--good)]"><Check size={20} strokeWidth={2.6} /></motion.span>}
          {mode === 'error' && <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={still ? { scale: 1, opacity: 1 } : { scale: 1, opacity: 1, x: [0, -5, 5, -3, 3, 0] }} transition={{ duration: 0.5 }} className="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-bad/10 text-bad"><TriangleAlert size={20} /></motion.span>}
        </div>

        {/* my device: a phone's top edge faces right; a laptop simply faces its partner */}
        <motion.div className="relative z-[1] h-[78px] w-[132px] shrink-0" animate={{ x: near }} transition={still ? { duration: 0 } : spring}>
          <motion.div className={youKind === 'laptop' ? 'absolute left-1/2 top-1/2 -ml-[58px] -mt-[39px]' : 'absolute left-1/2 top-1/2 -ml-[33px] -mt-[66px]'} style={{ rotate: youKind === 'laptop' ? 0 : 90 }} animate={still ? undefined : { y: [0, -3, 0] }} transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}>
            <Device kind={youKind} name={you} lit={joined} tone={mode === 'error' ? 'bad' : undefined} />
          </motion.div>
        </motion.div>

        {/* nearby device */}
        <motion.div className="relative z-[1] h-[78px] w-[132px] shrink-0" animate={{ x: -near, opacity: peerHere ? 1 : 0.55 }} transition={still ? { duration: 0 } : spring}>
          <motion.div className={(peerKind ?? 'phone') === 'laptop' ? 'absolute left-1/2 top-1/2 -ml-[58px] -mt-[39px]' : 'absolute left-1/2 top-1/2 -ml-[33px] -mt-[66px]'} style={{ rotate: (peerKind ?? 'phone') === 'laptop' ? 0 : -90 }} animate={still ? undefined : { y: [0, 3, 0] }} transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut' }}>
            <Device kind={peerKind ?? (youKind === 'laptop' ? 'phone' : 'laptop')} name={peer ?? '?'} ghost={!peerHere} lit={joined} tone={mode === 'error' ? 'bad' : undefined} />
          </motion.div>
        </motion.div>
      </div>
      <div className="flex justify-between gap-3 px-4 pb-3 text-[12px] font-medium text-[#2b2722] sm:px-7">
        <span className="min-w-0 max-w-[45%] truncate">{you} <span className="text-[#6f6655]">· this device</span></span>
        <span className="min-w-0 max-w-[45%] truncate text-right">{peerHere && peer ? peer : <span className="text-[#6f6655]">Nearby device</span>}</span>
      </div>
    </div>
  )
}
