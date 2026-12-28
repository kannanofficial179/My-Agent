import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Barcode, Camera as Cam, ChevronLeft, ChefHat, FileText, Heart, Images, PencilLine, Search, Sparkles, Trash2, X } from 'lucide-react'
import { Button, Modal, Progress, cx } from '@/components/ui'
import { Loader } from '@/components/Loader'
import { askConfirm } from '@/components/Dialogs'
import { newId } from '@/lib/game'
import { fieldClass } from '@/settings/kit'
import { CATEGORIES, type Category } from '../data/dishes'
import { mealAt, scale, total } from '../calc'
import { CUISINE_NAME, gramsFor, identify, search } from '../foods'
import { foodFromLabel, goodBarcode, labelProblem, lookup, readBars, readLabel, type LabelRead } from '../label'
import { hear } from '../parse'
import { MAX_SHOTS, prepare, type Shot } from '../photos'
import { addEntry, changeEntry, favouriteOf, keepPhoto, photo, removeRow, repeatEntry, saveFood, saveProfile, toggleFavourite, typeOf } from '../store'
import { EMPTY, NUTRIENT_INFO, type Food, type LogEntry, type Meal, type Nutrient, type Nutrients } from '../types'
import { lookAt, photoAiBlock, providerName, type Seen } from '../vision'
import { Camera, useCamera } from './Camera'
import { Chip, Notice, Photo, amount, errorOf, n0, useCatalogue, useDiary, useName } from './parts'
import { Qty, Review, draftOf, draftOfGuess, draftOfItem, itemOf, type Draft } from './Review'

export type Way = 'home' | 'camera' | 'gallery' | 'photos' | 'search' | 'barcode' | 'label' | 'manual' | 'recipe' | 'saved'
export interface Opening { way: Way; meal?: Meal; edit?: LogEntry; /** A photo that arrived from the chat. */ photo?: Blob; date?: string }
type Step = Exclude<Way, 'gallery'> | 'review'
interface Pic extends Shot { url: string }
const local = (at: number) => { const d = new Date(at - new Date(at).getTimezoneOffset() * 60_000); return d.toISOString().slice(0, 16) }
const TITLE: Record<Step, string> = { home: 'Add food', camera: 'Capture your meal', photos: 'Your photos', search: 'Find a food', barcode: 'Scan a packet', label: 'Read a nutrition label', manual: 'Enter it yourself', recipe: 'My own recipe', saved: 'Saved photos', review: 'Check before saving' }

export function AddFood({ open, onClose, onSaved }: { open: Opening; onClose: () => void; onSaved: (text: string) => void }) {
  const { cat, failed, retry } = useCatalogue(), d = useDiary(), name = useName(), e = open.edit
  const [step, setStep] = useState<Step>(open.photo ? 'photos' : e ? 'review' : open.way === 'gallery' ? 'home' : open.way), [drafts, setDrafts] = useState<Draft[]>([]), [pics, setPics] = useState<Pic[]>([]), [swap, setSwap] = useState<string | null>(null)
  const [meal, setMeal] = useState<Meal | undefined>(e ? e.meal : open.meal ?? mealAt(Date.now())), [at, setAt] = useState(() => local(e?.at ?? Date.now())), [note, setNote] = useState(e?.note ?? ''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [keep, setKeep] = useState(d.profile.keepPhotos)
  const file = useRef<HTMLInputElement>(null), key = useRef(newId()), from = useRef<LogEntry['method']>('search'), startAt = useRef(at), urls = useRef<string[]>([])
  useEffect(() => { const all = urls.current; return () => all.forEach((u) => URL.revokeObjectURL(u)) }, [])
  useEffect(() => { if (e && cat && !drafts.length) setDrafts(e.items.map((i) => { const f = cat.byId.get(i.foodId) ?? d.foods.find((x) => x.food.id === i.foodId)?.food; return draftOfItem(i, f ?? { id: i.foodId, name: i.name, ta: i.ta, also: [], group: 'other', source: i.source, cuisine: 'indian', per100: scale(i.n, 10_000 / i.grams), portions: [{ unit: i.unit, grams: i.grams / i.qty }], usual: i.grams, liquid: false }) })) }, [cat, e]) // eslint-disable-line react-hooks/exhaustive-deps
  const addPhoto = async (b: Blob) => { setError(''); try { const s = await prepare(b), url = URL.createObjectURL(s.blob); urls.current.push(url); setPics((l) => [...l, { ...s, url }].slice(0, MAX_SHOTS)); from.current = 'photo'; setStep('photos') } catch (x) { setError(errorOf(x)) } }
  const once = useRef(false); useEffect(() => { if (once.current) return; once.current = true; if (open.photo) void addPhoto(open.photo); else if (open.way === 'gallery') file.current?.click() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const gallery = () => file.current?.click()
  const take = (f: Food, method: LogEntry['method'] = 'search') => { if (!drafts.length && !pics.length) from.current = method; if (swap) { setDrafts((l) => l.map((x) => (x.key === swap ? { ...draftOf(f), key: x.key, seen: x.seen, confidence: x.confidence, corrected: true } : x))); setSwap(null) } else setDrafts((l) => [...l, draftOf(f)]); setStep('review') }
  const save = async () => {
    if (!cat) return; setBusy(true); setError('')
    try {
      const items = drafts.map((x) => itemOf(cat, x)).filter((x) => !!x), when = at === startAt.current ? e?.at : +new Date(at); if (when !== undefined && !Number.isFinite(when)) throw new Error('Check the date and time.')
      const type = typeOf(items, new Map([...cat.byId, ...d.foods.map((f) => [f.food.id, f.food] as const)]))
      if (e) await changeEntry(e.id, { items, meal, note: note.trim() || undefined, type, ...(when !== e.at ? { at: when } : {}) })
      else { const photos: string[] = []; if (keep) for (const p of pics) photos.push(await keepPhoto(p.blob, p.thumb)); await addEntry({ type, items, meal, at: when, note, photos, method: from.current, key: key.current }); if (pics.length && keep !== d.profile.keepPhotos && d.set) await saveProfile({ keepPhotos: keep }) }
      onSaved(e ? 'Your changes are saved.' : 'Saved to your diary.')
    } catch (x) { setError(errorOf(x)); setBusy(false) }
  }
  const back = () => { setError(''); if (swap) { setSwap(null); setStep('review') } else setStep(step === 'review' ? (pics.length ? 'photos' : 'search') : drafts.length ? 'review' : 'home') }
  const close = () => { if (drafts.length && !e && !busy) void askConfirm('Close without saving this meal?', { yes: 'Close' }).then((y) => { if (y) onClose() }); else onClose() }
  const recent = useMemo(() => new Set(d.logs.slice(-40).flatMap((l) => l.items.map((i) => i.foodId))), [d.logs])
  return (
    <Modal open wide title={e && step === 'review' ? 'Edit entry' : swap ? 'Choose the right food' : TITLE[step]} onClose={close}>
      <input ref={file} type="file" accept="image/*" multiple hidden data-testid="photo-input" onChange={async (x) => { const l = [...(x.target.files ?? [])].slice(0, MAX_SHOTS); x.target.value = ''; for (const f of l) await addPhoto(f) }} />
      {step !== 'home' && !(e && step === 'review') && <button type="button" onClick={back} className="-mt-2 mb-3 inline-flex min-h-10 items-center gap-1 rounded-full pr-3 text-[13px] font-medium text-muted hover:text-ink"><ChevronLeft size={16} />Back</button>}
      {error && step !== 'review' && <Notice tone="bad" className="mb-3">{error}</Notice>}
      {!cat ? failed ? <div className="space-y-3"><Notice tone="bad">The food list couldn’t be opened. Check your connection and try again.</Notice><Button onClick={retry}>Try again</Button></div> : <div className="flex items-center gap-3 py-10 text-[14px] text-muted" role="status"><Loader />Opening the food list…</div>
        : step === 'home' ? <Start open={open} go={setStep} gallery={gallery} onSaid={(l, m) => { from.current = 'manual'; if (m) setMeal(m); setDrafts((x) => [...x, ...l]); setStep('review') }} />
        : step === 'camera' ? <Camera onShot={addPhoto} onGallery={gallery} onClose={back} />
        : step === 'saved' ? <SavedPhotos onPick={(b) => void addPhoto(b)} />
        : step === 'photos' ? <Photos pics={pics} remove={(i) => setPics((l) => l.filter((_, n) => n !== i))} more={() => setStep('camera')} gallery={gallery} onSeen={(g) => { setDrafts((l) => [...l, ...g.map(draftOfGuess)]); setStep('review') }} byHand={() => setStep(drafts.length ? 'review' : 'search')} />
        : step === 'search' ? <Finder onPick={(f) => take(f)} recent={recent} manual={() => setStep('manual')} onAgain={async (l) => { try { await repeatEntry(l, key.current); onSaved('Added again.') } catch (x) { setError(errorOf(x)) } }} />
        : step === 'barcode' ? <Packet onFood={(f) => take(f, 'barcode')} label={() => setStep('label')} />
        : step === 'label' ? <Label onFood={(f) => take(f, 'label')} />
        : step === 'manual' ? <Manual onFood={(f) => take(f, 'manual')} />
        : step === 'recipe' ? <Recipe onFood={(f) => take(f, 'manual')} />
        : <Review cat={cat} profile={d.profile} t={d.t} drafts={drafts} setDrafts={setDrafts} meal={meal} setMeal={setMeal} at={at} setAt={setAt} note={note} setNote={setNote} onMore={() => setStep('search')} onSwap={(k) => { setSwap(k); setStep('search') }} onSave={() => void save()} saveLabel={e ? 'Save changes' : undefined} busy={busy} error={error}
            extra={pics.length > 0 && <label className="mt-4 flex items-start gap-3 rounded-2xl bg-surface-2 p-3.5 text-[13px]"><input type="checkbox" checked={keep} onChange={(x) => setKeep(x.target.checked)} className="mt-0.5 h-5 w-5 accent-[var(--accent)]" /><span><b className="font-semibold">Keep {pics.length === 1 ? 'the photo' : `the ${pics.length} photos`} with this meal</b><span className="mt-0.5 block text-muted">Stored only on this device. You can delete {pics.length === 1 ? 'it' : 'them'} later and keep the meal. Unticked, {pics.length === 1 ? 'the photo is' : 'the photos are'} dropped now.</span></span></label>} />}
      {step === 'review' && drafts.length === 0 && cat && <p className="mt-3 text-center text-[13px] text-muted">Nothing here yet. Add a food{pics.length ? ', or go back to your photos' : ''}.</p>}
      <span className="sr-only" aria-live="polite">{step === 'review' ? drafts.map((x) => x.food && name(x.food)).join(', ') : ''}</span>
    </Modal>
  )
}

function Start({ open, go, gallery, onSaid }: { open: Opening; go: (s: Step) => void; gallery: () => void; onSaid: (l: Draft[], meal?: Meal) => void }) {
  const { cat } = useCatalogue(), { foods, profile } = useDiary(), [line, setLine] = useState(''), [err, setErr] = useState('')
  const read = () => {
    if (!cat || !line.trim()) return; setErr(''); const h = hear(/^(?:i|we|for|at|my|yesterday)\b/i.test(line.trim()) ? line : `I had ${line}`), l: Draft[] = [], lost: string[] = []
    // An amount that wasn't written stays empty, and has to be filled in before saving.
    for (const i of h?.items ?? []) { const f = identify(cat, i.phrase, { cuisines: profile.cuisines, own: foods.map((x) => x.food) }); if (!f) { lost.push(i.phrase); continue } const d = draftOf(f.food), unit = i.unit && gramsFor(f.food, 1, i.unit) !== null ? i.unit : undefined; l.push({ ...d, ...(unit ? { unit } : {}), qty: i.qty ?? '', ...(f.sure ? {} : { unsure: true, options: f.others }) }) }
    if (lost.length) return setErr(`“${lost.join('”, “')}” isn’t in the food list. Try another name, or enter it yourself.`); if (!l.length) return setErr(h?.waterMl || h?.waterAsked ? 'Water has its own card on the Today page.' : 'Write what you had with its amount, like “2 idli, 1 cup sambar”.'); onSaid(l, h?.meal)
  }
  const big = 'flex min-h-[92px] flex-col items-start justify-between rounded-2xl p-4 text-left transition active:scale-[.98]', small = 'flex min-h-12 items-center gap-3 rounded-2xl bg-surface-2 px-4 text-left text-[14px] font-medium transition hover:bg-surface-3'
  return <div className="space-y-3">{open.meal && <p className="text-[13px] text-muted">For {open.meal}</p>}
    <form onSubmit={(e) => { e.preventDefault(); read() }}><label className="block text-[14px] font-semibold" htmlFor="meal-line">Write the whole meal</label><div className="mt-2 flex gap-2"><input id="meal-line" className={fieldClass} placeholder="2 idli, 1 cup sambar, filter coffee" value={line} onChange={(e) => setLine(e.target.value)} maxLength={300} enterKeyHint="go" /><Button type="submit" variant="primary" className="h-11 shrink-0" disabled={!cat || !line.trim()}>Next</Button></div>{err && <Notice tone="warn" className="mt-2">{err}</Notice>}</form>
    <div className="grid grid-cols-2 gap-3"><button type="button" onClick={() => go('camera')} className={`${big} bg-accent text-white`}><Cam size={22} /><span className="text-[15px] font-semibold">Take a photo</span></button><button type="button" onClick={() => go('search')} className={`${big} bg-ink text-bg`}><Search size={22} /><span className="text-[15px] font-semibold">Search foods</span></button></div>
    <div className="grid gap-2 sm:grid-cols-2"><button type="button" className={small} onClick={gallery}><Images size={18} />Choose a photo</button><button type="button" className={small} onClick={() => go('saved')}><Images size={18} />A photo saved earlier</button><button type="button" className={small} onClick={() => go('barcode')}><Barcode size={18} />Scan a packet’s barcode</button><button type="button" className={small} onClick={() => go('label')}><FileText size={18} />Read a nutrition label</button><button type="button" className={small} onClick={() => go('manual')}><PencilLine size={18} />Enter it yourself</button><button type="button" className={small} onClick={() => go('recipe')}><ChefHat size={18} />Make my own recipe</button></div></div>
}

function Photos({ pics, remove, more, gallery, onSeen, byHand }: { pics: Pic[]; remove: (i: number) => void; more: () => void; gallery: () => void; onSeen: (g: Extract<Seen, { ok: true }>['guesses']) => void; byHand: () => void }) {
  const { cat } = useCatalogue(), { profile } = useDiary(), [work, setWork] = useState<{ text: string; part: number } | null>(null), [fail, setFail] = useState<Extract<Seen, { ok: false }> | null>(null), stop = useRef<AbortController | null>(null), block = photoAiBlock(profile), [ask, setAsk] = useState(false)
  useEffect(() => () => stop.current?.abort(), [])
  const run = async (p = profile) => {
    if (!cat) return; setAsk(false); setFail(null); const c = new AbortController(); stop.current = c
    const r = await lookAt(cat, pics.map((x) => x.blob), p, { signal: c.signal, onStep: (s, part) => setWork({ part, text: s === 'preparing' ? 'Preparing your photo…' : s === 'sending' ? `Sent to ${providerName()}. Waiting for its answer…` : 'Matching what it saw with the food list…' }) }); if (stop.current !== c) return
    setWork(null); if (r.ok) onSeen(r.guesses); else setFail(r)
  }
  const agree = async () => { try { run(await saveProfile({ photoAi: Date.now() })) } catch (x) { setFail({ ok: false, reason: 'failed', message: errorOf(x) }) } }
  return <div>
    <div className={cx('grid gap-2.5', pics.length > 1 ? 'grid-cols-2 sm:grid-cols-3' : '')}>{pics.map((p, i) => <div key={p.url} className="relative overflow-hidden rounded-2xl bg-surface-2"><img src={p.url} alt={`Meal photo ${i + 1}`} className={cx('w-full object-cover', pics.length > 1 ? 'aspect-square' : 'max-h-[42dvh]')} /><button type="button" disabled={!!work} aria-label={`Remove photo ${i + 1}`} onClick={() => remove(i)} className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-full bg-black/60 text-white"><X size={17} /></button></div>)}</div>
    {!pics.length && <Notice>No photo yet. Take one or choose one.</Notice>}
    {!work && pics.length < MAX_SHOTS && <div className="mt-3 flex flex-wrap gap-2"><Button onClick={more} icon={<Cam size={16} />}>{pics.length ? 'Take another' : 'Take a photo'}</Button><Button onClick={gallery} icon={<Images size={16} />}>From gallery</Button></div>}
    {work ? <div className="mt-4 rounded-2xl bg-surface-2 p-4" role="status"><p className="text-[14px] font-medium">{work.text}</p><div className="mt-3 flex items-center gap-3"><Progress value={work.part * 100} className="flex-1" /><span className="text-[13px] tabular-nums text-muted">{Math.round(work.part * 100)}% of 100%</span></div><Button className="mt-3" size="sm" onClick={() => stop.current?.abort()}>Stop</Button></div>
      : ask ? <div className="mt-4 rounded-2xl border border-line p-4"><p className="text-[15px] font-semibold">Send {pics.length === 1 ? 'this photo' : 'these photos'} to {providerName()}?</p><ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-muted"><li>Only the {pics.length === 1 ? 'picture is' : 'pictures are'} sent, made smaller and without place or camera details, so your AI service can name the dishes.</li><li>Your name, age, weight, goals and diary are not sent.</li><li>Hobbay doesn’t use your photos to train anything. What the service keeps is set by its own policy.</li><li>You check every food before anything is saved. You can take this permission back in your nutrition profile.</li></ul><div className="mt-4 flex flex-wrap gap-2"><Button variant="primary" onClick={() => void agree()}>Agree and recognise</Button><Button onClick={() => { setAsk(false); byHand() }}>No, add by name</Button></div></div>
      : pics.length > 0 && <div className="mt-4 space-y-2.5">{fail && <Notice tone="warn">{fail.message}</Notice>}
        {block?.reason === 'setup' ? <Notice>{block.message} <Link to="/settings?s=assistant" className="font-medium text-accent underline">Connect one in Settings</Link></Notice> : block?.reason === 'offline' ? <Notice tone="warn">{block.message}</Notice> : <Button className="w-full" size="lg" variant="primary" icon={<Sparkles size={17} />} onClick={() => (block?.reason === 'consent' ? setAsk(true) : void run())}>{fail ? 'Try recognising again' : 'Recognise the food'}</Button>}
        <Button className="w-full" size="lg" onClick={byHand} icon={<Search size={17} />}>Add the food by name</Button></div>}
  </div>
}
function SavedPhotos({ onPick }: { onPick: (b: Blob) => void }) {
  const { logs } = useDiary(), ids = [...new Set(logs.flatMap((l) => l.photos))].reverse().slice(0, 60)
  return ids.length ? <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{ids.map((id) => <button key={id} type="button" aria-label="Use this photo" className="overflow-hidden rounded-2xl" onClick={async () => { const p = await photo(id); if (p) onPick(p.blob) }}><Photo id={id} className="aspect-square w-full" /></button>)}</div> : <Notice>No meal photos are saved on this device yet.</Notice>
}

function Finder({ onPick, recent, manual, onAgain }: { onPick: (f: Food) => void; recent: Set<string>; manual: () => void; onAgain: (l: LogEntry) => Promise<void> }) {
  const { cat } = useCatalogue(), d = useDiary(), name = useName(), [q, setQ] = useState(''), [group, setGroup] = useState<Category | undefined>(), [full, setFull] = useState(false), own = d.foods.map((f) => f.food)
  const found = useMemo(() => (cat ? search(cat, q, { limit: full ? 200 : 40, cuisines: d.profile.cuisines, own, recent, category: group }) : []), [cat, q, group, full, d.profile.cuisines, d.foods, recent]) // eslint-disable-line react-hooks/exhaustive-deps
  const lately = useMemo(() => { const seen = new Set<string>(), out: Food[] = []; for (const l of [...d.logs].reverse()) for (const i of l.items) if (!seen.has(i.foodId)) { seen.add(i.foodId); const f = cat?.byId.get(i.foodId) ?? own.find((o) => o.id === i.foodId); if (f) out.push(f) } return out.slice(0, 8) }, [d.logs, cat, d.foods]) // eslint-disable-line react-hooks/exhaustive-deps
  const row = (f: Food) => <li key={f.id}><button type="button" onClick={() => onPick(f)} className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl px-3 py-2 text-left hover:bg-surface-2"><span className="min-w-0"><span className="block break-words text-[14.5px] font-medium">{name(f)}</span><span className="block text-[12px] text-muted">{f.source === 'custom' ? 'Yours' : f.source === 'barcode' || f.source === 'label' ? f.brand ?? 'Packaged' : CUISINE_NAME[f.cuisine]}{f.portions[0] && ` · 1 ${f.portions[0].unit} is about ${n0(f.portions[0].grams)} g`}</span></span>{!d.profile.hideCalories && f.per100.kcal !== null && <span className="shrink-0 text-right text-[12.5px] text-muted"><b className="text-[14px] font-semibold text-ink">{n0(f.per100.kcal * (f.portions[0]?.grams ?? 100) / 100)}</b> kcal</span>}</button></li>
  return <div>
    <div className="relative"><Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden /><input autoFocus type="search" aria-label="Search foods" placeholder="idli, thayir sadam, சாம்பார், apple…" className={`${fieldClass} pl-10`} value={q} onChange={(e) => { setQ(e.target.value); setFull(false) }} /></div>
    <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">{CATEGORIES.map((c) => <Chip key={c} on={group === c} onClick={() => { setGroup(group === c ? undefined : c); setFull(false) }} className="shrink-0">{c}</Chip>)}</div>
    {q || group ? found.length ? <><ul className="mt-2" aria-label="Foods found" data-testid="found">{found.map(row)}</ul>{found.length === 40 && !full && <Button className="mt-2 w-full" onClick={() => setFull(true)}>Show more</Button>}</> : <Notice className="mt-3">Nothing matches “{q}”{group && ` in ${group}`}. Try another spelling, or <button type="button" className="font-medium text-accent underline" onClick={manual}>enter it yourself</button>.</Notice>
      : <div className="mt-3 space-y-4">{d.favourites.length > 0 && <div><h3 className="mb-1 px-1 text-[13px] font-semibold">Favourites</h3><ul>{d.favourites.map((f) => <li key={f.id} className="flex items-center gap-1"><button type="button" className="min-h-12 min-w-0 flex-1 rounded-2xl px-3 text-left text-[14px] hover:bg-surface-2" onClick={() => void onAgain({ id: '', owner: '', kind: 'log', type: f.type, items: f.items, meal: mealAt(Date.now()), photos: [], at: 0, date: '', tz: '', method: 'again', key: '', createdAt: 0, updatedAt: 0 })}><span className="block truncate font-medium">{f.name}</span><span className="text-[12px] text-muted">{f.items.map(amount).join(', ')}</span></button><button type="button" aria-label={`Remove ${f.name} from favourites`} onClick={() => void removeRow(f.id)} className="grid h-11 w-11 place-items-center text-muted hover:text-bad"><Trash2 size={16} /></button></li>)}</ul></div>}
        {lately.length > 0 ? <div><h3 className="mb-1 px-1 text-[13px] font-semibold">Eaten lately</h3><ul>{lately.map(row)}</ul></div> : <p className="px-1 text-[13px] text-muted">Search in English, Tamil, or Tamil in English letters. Spelling doesn’t have to be exact.</p>}</div>}
  </div>
}

function Packet({ onFood, label }: { onFood: (f: Food) => void; label: () => void }) {
  const [on, setOn] = useState(false), c = useCamera(on), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [got, setGot] = useState<{ food: Omit<Food, 'id'>; missing: Nutrient[] } | null>(null), { foods } = useDiary()
  const find = async (raw: string) => { const g = goodBarcode(raw); if (!g) return setErr('That isn’t a complete barcode number. Check the digits under the bars.'); setErr(''); setGot(null); setCode(g); setOn(false); c.stop(); const mine = foods.find((f) => f.food.barcode === g); if (mine) return onFood(mine.food); setBusy(true); const r = await lookup(g); setBusy(false); if (r.ok) setGot(r); else setErr(r.message) }
  const go = useRef(find); go.current = find
  useEffect(() => {
    if (!c.on) return; let done = false; const canvas = document.createElement('canvas'), x = canvas.getContext('2d', { willReadFrequently: true })
    const t = setInterval(() => { const v = c.video.current; if (done || !v?.videoWidth || !x) return; const k = Math.min(1, 1000 / v.videoWidth); canvas.width = v.videoWidth * k; canvas.height = v.videoHeight * k; x.drawImage(v, 0, 0, canvas.width, canvas.height); const r = readBars(x.getImageData(0, 0, canvas.width, canvas.height)); if (r) { done = true; navigator.vibrate?.(30); void go.current(r) } }, 180)
    return () => { done = true; clearInterval(t) }
  }, [c.on, c.video])
  return <div>
    {on && <div className="relative mb-3 aspect-video overflow-hidden rounded-3xl bg-black"><video ref={c.video} muted playsInline aria-label="Camera view" className="h-full w-full object-cover" /><div aria-hidden className="absolute inset-x-[8%] top-1/2 h-px bg-white/80" /><p className="absolute inset-x-0 bottom-2 text-center text-[12.5px] font-medium text-white">Hold the bars level across the line</p></div>}
    {on && c.error && <Notice tone="warn" className="mb-3">{c.error.replace('choose a photo instead', 'type the number instead').replace('Choose a photo instead', 'Type the number instead')}</Notice>}
    <Button className="w-full" size="lg" variant={on ? 'soft' : 'primary'} icon={<Barcode size={18} />} onClick={() => { if (on) c.stop(); setOn(!on) }}>{on ? 'Stop the camera' : 'Scan with the camera'}</Button>
    <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void find(code) }}><input inputMode="numeric" aria-label="Barcode number" placeholder="Or type the number under the bars" className={fieldClass} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 14))} /><Button type="submit" className="h-11 shrink-0" disabled={busy || code.length < 8}>Find</Button></form>
    {busy && <p role="status" className="mt-3 flex items-center gap-2 text-[13px] text-muted"><Loader size={15} />Looking in the public product list…</p>}
    {err && <Notice tone="warn" className="mt-3">{err} <button type="button" className="font-medium text-accent underline" onClick={label}>Read or enter the label</button></Notice>}
    {got && <div className="mt-3 rounded-2xl border border-line p-4" data-testid="product"><p className="text-[15px] font-semibold">{got.food.name}</p>{got.food.brand && <p className="text-[13px] text-muted">{got.food.brand}</p>}<Values v={got.food.per100} /><p className="mt-2 text-[12px] text-muted">From Open Food Facts, a list anyone can edit. Compare it with the packet.{got.missing.length > 0 && ` Not listed: ${got.missing.map((k) => NUTRIENT_INFO[k].label.toLowerCase()).join(', ')}.`}</p><Button className="mt-3" variant="primary" onClick={async () => { try { onFood(await saveFood(got.food)) } catch (x) { setErr(errorOf(x)) } }}>It matches, use it</Button></div>}
    <p className="mt-3 text-[12px] text-muted">Only the barcode number is sent, to look the product up.</p>
  </div>
}
const Values = ({ v }: { v: Nutrients }) => <dl className="mt-2 grid grid-cols-2 gap-x-5 gap-y-1 text-[13px]">{(['kcal', 'protein', 'carbs', 'fat', 'fibre', 'sugar', 'sodium'] as const).map((k) => <div key={k} className="flex justify-between"><dt className="text-muted">{NUTRIENT_INFO[k].label}</dt><dd>{v[k] === null ? 'not given' : `${v[k]} ${NUTRIENT_INFO[k].unit}`}</dd></div>)}<p className="col-span-2 text-[12px] text-muted">In 100 g or 100 ml</p></dl>

const FIELDS: Nutrient[] = ['kcal', 'protein', 'carbs', 'sugar', 'fat', 'satfat', 'fibre', 'sodium']
function FoodForm({ start, read, onFood, source }: { start?: Partial<Nutrients>; read?: LabelRead; onFood: (f: Food) => void; source: 'label' | 'custom' }) {
  const [name, setName] = useState(''), [brand, setBrand] = useState(''), [per, setPer] = useState<'100' | 'serving'>(read?.per === 'serving' ? 'serving' : '100'), [serving, setServing] = useState<number | ''>(read?.servingG ?? ''), [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(start ?? {}).map(([k, x]) => [k, String(x)]))), [liquid, setLiquid] = useState(false), [err, setErr] = useState('')
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); const values = Object.fromEntries(Object.entries(v).filter(([, x]) => x.trim() !== '' && Number.isFinite(+x)).map(([k, x]) => [k, +x])) as Partial<Nutrients>
    if (!name.trim()) return setErr('Give the food a name.'); if (values.kcal === undefined && values.protein === undefined) return setErr('Enter at least the energy or the protein.'); if (per === 'serving' && !serving) return setErr('Enter how much one serving weighs.')
    const f = foodFromLabel({ name: name.trim(), brand: brand.trim() || undefined, values, servingG: serving || undefined, perServing: per === 'serving', liquid }), odd = labelProblem(f.per100); if (odd) return setErr(odd)
    try { onFood(await saveFood({ ...f, source })) } catch (x) { setErr(errorOf(x)) }
  }
  return <form onSubmit={save} className="space-y-3">
    <label className="block text-[13px] text-muted">Name<input className={`${fieldClass} mt-1 text-ink`} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></label>
    {source === 'label' && <label className="block text-[13px] text-muted">Brand (optional)<input className={`${fieldClass} mt-1 text-ink`} value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={60} /></label>}
    <div className="flex flex-wrap items-center gap-2"><Chip on={per === '100'} onClick={() => setPer('100')}>Values for 100 g or ml</Chip><Chip on={per === 'serving'} onClick={() => setPer('serving')}>Values for one serving</Chip><Chip on={liquid} onClick={() => setLiquid(!liquid)}>It’s a drink</Chip></div>
    <div className="grid grid-cols-2 gap-3"><div className="text-[13px] text-muted">One serving, in g or ml{per === '100' && ' (optional)'}<div className="mt-1 text-ink"><Qty label="Serving size" value={serving} onChange={setServing} /></div></div>{FIELDS.map((k) => <label key={k} className="text-[13px] text-muted">{NUTRIENT_INFO[k].label} ({NUTRIENT_INFO[k].unit})<input inputMode="decimal" placeholder="not known" className={`${fieldClass} mt-1 text-ink`} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value.replace(',', '.').replace(/[^\d.]/g, '') })} /></label>)}</div>
    <p className="text-[12px] text-muted">Leave a box empty when you don’t know it. It is shown as “not known”, never as zero.</p>
    {err && <Notice tone="bad">{err}</Notice>}<Button type="submit" size="lg" variant="primary" className="w-full">Save this food and use it</Button>
  </form>
}
const Manual = ({ onFood }: { onFood: (f: Food) => void }) => <FoodForm source="custom" onFood={onFood} />
function Label({ onFood }: { onFood: (f: Food) => void }) {
  const [read, setRead] = useState<LabelRead | null>(null), [part, setPart] = useState<number | null>(null), [err, setErr] = useState(''), input = useRef<HTMLInputElement>(null), stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const run = async (f?: File) => { if (!f) return; setErr(''); setRead(null); setPart(0); const c = new AbortController(); stop.current = c; try { const s = await prepare(f, 2000), { recognise } = await import('@/files/extract/ocr'), [r] = await recognise([s.blob], (p) => setPart(p), c.signal), l = readLabel((r?.lines ?? []).join('\n')); if (l.found < 2) throw new Error('Not enough of the label could be read. Try a straight, well-lit photo, or type the values below.'); setRead(l) } catch (x) { setErr(errorOf(x)); setRead({ values: {}, per: 'unknown', found: 0 }) } finally { setPart(null) } }
  return <div><input ref={input} hidden type="file" accept="image/*" capture="environment" data-testid="label-input" onChange={(e) => { void run(e.target.files?.[0]); e.target.value = '' }} />
    <Notice className="mb-3">The label is read on this device. Nothing is sent anywhere. Check every number against the packet.</Notice>
    {part !== null ? <div role="status" className="rounded-2xl bg-surface-2 p-4"><p className="text-[14px] font-medium">Reading the label…</p><div className="mt-2 flex items-center gap-3"><Progress value={part * 100} className="flex-1" /><span className="text-[13px] tabular-nums text-muted">{Math.round(part * 100)}% of 100%</span></div></div> : <Button size="lg" className="w-full" variant={read ? 'soft' : 'primary'} onClick={() => input.current?.click()} icon={<Cam size={17} />}>{read ? 'Take the photo again' : 'Photo of the label'}</Button>}
    {err && <Notice tone="warn" className="mt-3">{err}</Notice>}
    {read ? <div className="mt-4">{read.found > 0 && <p className="mb-3 text-[13px] text-muted">{read.found} values were read.{read.per === 'unknown' && ' It isn’t clear whether they are for 100 g or for one serving, so please choose.'}</p>}<FoodForm key={read.found + JSON.stringify(read.values)} source="label" start={read.values} read={read} onFood={onFood} /></div> : part === null && <Button className="mt-2 w-full" onClick={() => setRead({ values: {}, per: 'unknown', found: 0 })}>Type the values instead</Button>}
  </div>
}
function Recipe({ onFood }: { onFood: (f: Food) => void }) {
  const { cat } = useCatalogue(), d = useDiary(), name = useName(), [title, setTitle] = useState(''), [rows, setRows] = useState<Draft[]>([]), [q, setQ] = useState(''), [cooked, setCooked] = useState<number | ''>(''), [serves, setServes] = useState<number | ''>(4), [err, setErr] = useState('')
  const found = cat && q ? search(cat, q, { limit: 6, cuisines: d.profile.cuisines, own: d.foods.map((f) => f.food) }) : [], items = cat ? rows.map((r) => itemOf(cat, r)).filter((i) => !!i) : [], raw = items.reduce((s, i) => s + i.grams, 0), t = total(items), weight = cooked || raw
  const save = async () => { if (!title.trim()) return setErr('Give the recipe a name.'); if (!items.length || items.length !== rows.length) return setErr('Add the ingredients with their amounts.'); if (!serves) return setErr('Enter how many servings it makes.')
    const per100 = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, t.missing[k as Nutrient] ? null : t[k as Nutrient] === null ? null : Math.round(t[k as Nutrient]! / weight * 10_000) / 100])) as Nutrients, one = Math.round(weight / serves), hold = new Set(items.flatMap((i) => cat!.byId.get(i.foodId)?.allergens ?? []))
    try { onFood(await saveFood({ name: title, also: [], group: 'other', source: 'custom', cuisine: 'tamil', per100, portions: [{ unit: 'serving', grams: one }], usual: one, liquid: false, ingredients: items.map((i) => ({ name: i.name, grams: i.grams })), allergens: [...hold] })) } catch (x) { setErr(errorOf(x)) } }
  return <div className="space-y-3"><label className="block text-[13px] text-muted">Recipe name<input className={`${fieldClass} mt-1 text-ink`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} /></label>
    <ul className="space-y-2">{rows.map((r) => <li key={r.key} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-[14px]">{r.food && name(r.food)}</span><span className="w-24"><Qty label={`Grams of ${r.food?.name}`} value={r.qty} onChange={(qty) => setRows((l) => l.map((x) => (x.key === r.key ? { ...x, qty } : x)))} /></span><span className="text-[13px] text-muted">g</span><button type="button" aria-label={`Remove ${r.food?.name}`} onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))} className="grid h-11 w-9 place-items-center text-muted"><X size={16} /></button></li>)}</ul>
    <input type="search" aria-label="Add an ingredient" placeholder="Add an ingredient: raw rice, onion, oil…" className={fieldClass} value={q} onChange={(e) => setQ(e.target.value)} />{found.length > 0 && <ul className="rounded-2xl border border-line">{found.map((f) => <li key={f.id}><button type="button" className="min-h-11 w-full px-3 text-left text-[14px] hover:bg-surface-2" onClick={() => { setRows((l) => [...l, draftOf(f, { unit: 'g', qty: 100 })]); setQ('') }}>{name(f)}</button></li>)}</ul>}
    <div className="grid grid-cols-2 gap-3 text-[13px] text-muted"><div>Weight when cooked, in g<div className="mt-1 text-ink"><Qty label="Weight when cooked" value={cooked} onChange={setCooked} /></div></div><div>Servings it makes<div className="mt-1 text-ink"><Qty label="Servings" value={serves} onChange={setServes} /></div></div></div>
    <p className="text-[12px] text-muted">{cooked ? '' : `Without a cooked weight, the ${n0(raw)} g of ingredients are used. `}Weighing the finished pot makes this much more accurate.</p>
    {items.length > 0 && serves && <p className="text-[13px]">One serving: {!d.profile.hideCalories && t.kcal !== null && `${n0(t.kcal / serves)} kcal, `}{t.protein !== null && `${n0(t.protein / serves)} g protein`}</p>}
    {err && <Notice tone="bad">{err}</Notice>}<Button size="lg" variant="primary" className="w-full" onClick={() => void save()}>Save my recipe and use it</Button></div>
}
export const FavouriteButton = ({ e }: { e: LogEntry }) => { useDiary(); const on = !!favouriteOf(e.items); return <button type="button" aria-pressed={on} aria-label={on ? 'Remove from favourites' : 'Add to favourites'} onClick={() => void toggleFavourite(e)} className={cx('grid h-10 w-10 place-items-center rounded-full hover:bg-surface-2', on ? 'text-accent' : 'text-muted')}><Heart size={17} fill={on ? 'currentColor' : 'none'} /></button> }
