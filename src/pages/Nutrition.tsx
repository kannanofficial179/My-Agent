import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Camera, Plus, Settings2, Undo2 } from 'lucide-react'
import { Button, Segmented } from '@/components/ui'
import { Loader } from '@/components/Loader'
import { blobOf, getFile } from '@/files/storage'
import { useNutritionPrefs } from '@/nutrition/prefs'
import { AddFood, type Opening } from '@/nutrition/ui/AddFood'
import { BodyTab } from '@/nutrition/ui/BodyTab'
import { Notice, useDiary } from '@/nutrition/ui/parts'
import { PlanTab } from '@/nutrition/ui/PlanTab'
import { ProfileTab } from '@/nutrition/ui/ProfileTab'
import { Reports } from '@/nutrition/ui/Reports'
import { Today } from '@/nutrition/ui/Today'
import { GOALS } from '@/nutrition/types'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/store/app'

const TABS = [['today', 'Today'], ['reports', 'Reports'], ['plan', 'Diet plan'], ['body', 'Body'], ['profile', 'Profile']] as const
type Tab = (typeof TABS)[number][0]
export default function Nutrition() {
  const p = useNutritionPrefs(), nav = useNavigate()
  if (!p.enabled) return <div className="grid min-h-[50vh] place-content-center justify-items-center gap-4 text-center"><p className="text-[17px] font-medium">Nutrition & Wellness is switched off</p><p className="max-w-[40ch] text-[14px] text-muted">Your records are kept. Switch it on again to see them.</p><Button variant="primary" onClick={() => nav('/settings?s=nutrition')}>Open its settings</Button></div>
  return <Open />
}
function Open() {
  const [q, setQ] = useSearchParams(), tab = (TABS.find(([t]) => t === q.get('tab'))?.[0] ?? 'today') as Tab, user = useAuth((s) => s.user), nav = useNavigate(), d = useDiary(), [open, setOpen] = useState<(Opening & { n: number }) | null>(null), [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null), [err, setErr] = useState(''), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const add = useCallback((o: Opening) => { setErr(''); setToast(null); setOpen({ ...o, n: Date.now() }) }, []), say = useCallback((text: string, undo?: () => void) => { clearTimeout(timer.current); setToast({ text, undo }); timer.current = setTimeout(() => setToast(null), 6000) }, []), go = (t: Tab) => setQ(t === 'today' ? {} : { tab: t }, { replace: true })
  useEffect(() => () => clearTimeout(timer.current), [])
  // Asked for from the chat or a link. The camera itself still waits for a tap, so a refresh never starts it.
  const want = q.get('add'), file = q.get('file')
  useEffect(() => {
    if (!want) return; setQ((x) => { const n = new URLSearchParams(x); n.delete('add'); n.delete('file'); return n }, { replace: true })
    if (want === 'photo' && file) void getFile(file).then(async (f) => { const b = f && (await blobOf(f)); if (b) add({ way: 'photos', photo: b }); else setErr('That photo isn’t on this device any more. Take or choose it again.') }, () => setErr('That photo couldn’t be opened. Take or choose it again.'))
    else add({ way: want === 'barcode' ? 'barcode' : want === 'search' ? 'search' : 'home' })
  }, [want, file, setQ, add])
  const h = new Date().getHours(), own = useApp((s) => s.profile?.name), name = (user?.name || own)?.split(' ')[0], goal = [...d.profile.goals.map((g) => GOALS[g]), d.profile.customGoal].filter(Boolean)
  return <div className="nutrition mx-auto max-w-[1080px] pb-28">
    <header className="mb-4 flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-[13px] text-muted">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1 className="text-[26px] font-semibold leading-tight tracking-tight sm:text-[30px]">{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}{name && `, ${name}`}</h1>{goal.length > 0 && <p className="mt-0.5 truncate text-[13px] text-muted">{goal.slice(0, 2).join(' and ')}{goal.length > 2 && ` and ${goal.length - 2} more`}</p>}</div>
      <div className="flex shrink-0 items-center gap-2"><button type="button" aria-label="Nutrition settings" onClick={() => nav('/settings?s=nutrition')} className="grid h-11 w-11 place-items-center rounded-full bg-surface-2"><Settings2 size={18} /></button><button type="button" aria-label="Your nutrition profile" onClick={() => go('profile')} className="grid h-11 w-11 place-items-center overflow-hidden rounded-full bg-accent/15 text-[16px] font-semibold text-accent">{user?.photo ? <img src={user.photo} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : (name?.[0] ?? 'H').toUpperCase()}</button></div></header>
    <div className="-mx-1 mb-4 overflow-x-auto px-1 pb-1"><div className="w-max"><Segmented label="Nutrition pages" value={tab} options={TABS.map(([value, label]) => ({ value, label }))} onChange={go} /></div></div>
    {err && <Notice tone="warn" className="mb-4">{err}</Notice>}
    {!d.ready ? <div role="status" className="flex items-center gap-3 py-16 text-[14px] text-muted"><Loader />Opening your diary…</div> : <>
      {!d.set && tab === 'today' && <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 p-4"><p className="max-w-[56ch] text-[14px]">Tell Hobbay a little about you to get guides that fit. You can also just start logging.</p><Button variant="primary" onClick={() => go('profile')}>Set up my profile</Button></div>}
      {tab === 'today' ? <Today add={add} say={say} plan={() => go('plan')} /> : tab === 'reports' ? <Reports /> : tab === 'plan' ? <PlanTab say={say} /> : tab === 'body' ? <BodyTab say={say} /> : <ProfileTab say={say} />}</>}
    <p className="mt-6 text-[12px] leading-relaxed text-muted">For everyday wellness, not medical advice. Food values are estimates and differ from kitchen to kitchen. Talk to a doctor or dietitian about any health condition.</p>
    {tab !== 'today' && tab !== 'profile' && <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+92px)] left-4 z-20 flex gap-2 lg:hidden"><Button variant="primary" className="h-12 shadow-md" icon={<Camera size={17} />} onClick={() => add({ way: 'camera' })}>Meal</Button><Button aria-label="Add food" className="h-12 bg-bg shadow-md" icon={<Plus size={17} />} onClick={() => add({ way: 'home' })}>Food</Button></div>}
    {open && <AddFood key={open.n} open={open} onClose={() => setOpen(null)} onSaved={(t) => { setOpen(null); say(t) }} />}
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+164px)] z-[80] flex justify-center px-4 lg:bottom-8">{toast && <div data-testid="said" className="pointer-events-auto flex min-h-12 items-center gap-3 rounded-full bg-ink px-5 text-[14px] font-medium text-bg shadow-lg">{toast.text}{toast.undo && <button type="button" className="inline-flex min-h-10 items-center gap-1 font-semibold underline" onClick={() => { toast.undo!(); setToast(null) }}><Undo2 size={15} />Undo</button>}</div>}</div>
  </div>
}
