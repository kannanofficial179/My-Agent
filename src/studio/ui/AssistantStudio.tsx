import { askConfirm } from '../../components/Dialogs'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Copy, ImagePlus, Pencil, Plus, Power, Sparkles, Star, Trash2 } from 'lucide-react'
import { Badge, Button, Card, Modal, Segmented, cx } from '@/components/ui'
import { usePagePublish } from '@/agent/page/context'
import { Field, inputCls } from '@/pa/forms'
import { errorText } from '@/life/ui/common'
import { ImageCropper } from '@/components/ImageCropper'
import { BOBO_ID, useStudio } from '../store'
import { ACCENTS, AVATARS, TEMPLATES } from '../templates'
import { CAPABILITIES, type AssistantCapability, type CustomAssistant } from '../types'

export function Avatar({ a, size = 40 }: { a: { avatar: string; accent: string; name: string }; size?: number }) {
  return a.avatar.startsWith('data:') ? <img src={a.avatar} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size, boxShadow: `0 0 0 2px ${a.accent}` }} />
    : <div aria-hidden className="grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size, background: `color-mix(in srgb, ${a.accent} 22%, transparent)`, boxShadow: `0 0 0 2px ${a.accent}`, fontSize: size * 0.5 }}>{a.avatar}</div>
}
const tone = (a: Pick<CustomAssistant, 'tone' | 'length' | 'motivation' | 'style' | 'language'>) => [a.tone, a.length, a.motivation, a.style, a.language].join(' · ')

function Editor({ initial, onDone }: { initial?: CustomAssistant; onDone: () => void }) {
  const [tpl, setTpl] = useState(initial?.template ?? (initial ? '' : 'coach'))
  const seed = TEMPLATES.find((t) => t.template === tpl)
  type Draft = Omit<CustomAssistant, 'id' | 'schema' | 'createdAt' | 'updatedAt'>
  const [d, setD] = useState<Draft>(() => initial ?? { ...(seed ?? TEMPLATES[0]), language: 'english', askClarifying: true, useContext: false, active: true })
  const [expertise, setExp] = useState(d.expertise.join(', ')); const [err, setErr] = useState(''); const file = useRef<HTMLInputElement>(null); const [crop, setCrop] = useState<File | null>(null)
  usePagePublish('studio', initial ? { entity: { type: 'assistant', id: initial.id, name: initial.name } } : null)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const pick = (id: string) => { const t = TEMPLATES.find((x) => x.template === id)!; setTpl(id); setD((x) => ({ ...x, ...t, language: x.language, askClarifying: x.askClarifying, useContext: x.useContext, active: x.active })); setExp(t.expertise.join(', ')) }
  const toggle = (c: AssistantCapability) => set('capabilities', d.capabilities.includes(c) ? d.capabilities.filter((x) => x !== c) : [...d.capabilities, c])
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); const draft = { ...d, expertise: expertise.split(',').map((x) => x.trim()).filter(Boolean), template: tpl || d.template }
    try { if (initial) await useStudio.getState().update(initial.id, draft); else await useStudio.getState().add(draft); onDone() } catch (x) { setErr(errorText(x)) }
  }
  const seg = <K extends 'tone' | 'length' | 'motivation' | 'style' | 'language'>(k: K, label: string, opts: [Draft[K], string][]) => <div className="space-y-1.5"><div className="text-[13px] text-muted">{label}</div><Segmented label={label} value={d[k]} onChange={(v) => set(k, v)} options={opts.map(([value, l]) => ({ value, label: l }))} /></div>
  return (
    <form onSubmit={submit} className="space-y-5">
      {!initial && <div><div className="mb-2 text-[13px] text-muted">Start from a template (you can change everything)</div><div className="flex flex-wrap gap-1.5">{TEMPLATES.map((t) => <button type="button" key={t.template} onClick={() => pick(t.template)} aria-pressed={tpl === t.template} className={cx('rounded-full px-3 py-1.5 text-[13px] font-medium transition', tpl === t.template ? 'bg-ink text-bg' : 'bg-surface-2 text-muted hover:text-ink')}>{t.avatar} {t.template === 'custom' ? 'Blank' : t.name}</button>)}</div></div>}
      <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface-2/50 p-4" aria-label="Preview"><Avatar a={d} size={56} /><div className="min-w-0"><div className="truncate text-lg font-semibold">{d.name || 'Unnamed'}</div><div className="truncate text-sm text-muted">{d.description || 'Add a short description'}</div><div className="text-[12px] text-muted">{tone(d)}</div></div></div>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Name"><input value={d.name} maxLength={40} onChange={(e) => set('name', e.target.value)} className={inputCls} aria-label="Assistant name" /></Field><Field label="Short description"><input value={d.description} maxLength={300} onChange={(e) => set('description', e.target.value)} className={inputCls} aria-label="Description" /></Field></div>
      <div className="space-y-2"><div className="text-[13px] text-muted">Avatar and colour</div>
        <div className="flex flex-wrap items-center gap-1.5">{AVATARS.map((v) => <button type="button" key={v} aria-label={`Avatar ${v}`} aria-pressed={d.avatar === v} onClick={() => set('avatar', v)} className={cx('grid h-9 w-9 place-items-center rounded-full text-lg', d.avatar === v ? 'bg-ink/10 ring-2 ring-accent' : 'bg-surface-2')}>{v}</button>)}
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden aria-label="Upload an avatar" onChange={(e) => { const f = e.target.files?.[0]; if (f) { if (/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) setCrop(f); else setErr('Choose a PNG, JPEG, WebP or GIF picture.') } e.target.value = '' }} />
          <Button type="button" size="sm" icon={<ImagePlus size={14} />} onClick={() => file.current?.click()}>Upload</Button></div>
        <div className="flex flex-wrap gap-1.5">{ACCENTS.map((c) => <button type="button" key={c} aria-label={`Colour ${c}`} aria-pressed={d.accent === c} onClick={() => set('accent', c)} className={cx('h-7 w-7 rounded-full', d.accent === c && 'ring-2 ring-ink ring-offset-2 ring-offset-bg')} style={{ background: c }} />)}</div>
        <p className="text-xs text-muted">An uploaded avatar stays on this device only.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">{seg('tone', 'Tone', [['friendly', 'Friendly'], ['professional', 'Professional']])}{seg('length', 'Replies', [['concise', 'Concise'], ['detailed', 'Detailed']])}{seg('motivation', 'Attitude', [['motivational', 'Motivational'], ['neutral', 'Neutral']])}{seg('style', 'Style', [['direct', 'Direct'], ['explanatory', 'Explanatory']])}{seg('language', 'Language', [['english', 'English'], ['tamil', 'Tamil'], ['thanglish', 'Thanglish']])}</div>
      <Field label="Personality"><input value={d.personality} onChange={(e) => set('personality', e.target.value)} className={inputCls} aria-label="Personality" /></Field>
      <Field label="Expertise (comma separated)"><input value={expertise} onChange={(e) => setExp(e.target.value)} className={inputCls} aria-label="Expertise" /></Field>
      <Field label="Your instructions"><textarea value={d.instructions} maxLength={2000} rows={4} onChange={(e) => set('instructions', e.target.value)} className={cx(inputCls, 'h-auto py-2')} aria-label="Custom instructions" /></Field>
      <p className="-mt-3 text-xs text-muted">Instructions shape the style of an online AI provider’s answers. They can’t turn off confirmations, widen what this assistant may use, or change privacy rules.</p>
      <div className="space-y-2"><div className="text-[13px] text-muted">What this assistant may use</div>
        <div className="grid gap-1.5 sm:grid-cols-2">{CAPABILITIES.map((c) => <label key={c.id} className="flex cursor-pointer items-start gap-2 rounded-xl bg-surface-2 p-2.5 text-sm"><input type="checkbox" checked={d.capabilities.includes(c.id)} onChange={() => toggle(c.id)} className="mt-0.5 accent-[var(--accent)]" /><span><span className="font-medium">{c.label}</span><span className="block text-xs text-muted">{c.desc}</span></span></label>)}</div>
        <p className="text-xs text-muted">Asking Bobo to use anything switched off here is declined. Creating assistants is reserved for Bobo. The online AI provider and web search follow their own switches in Settings.</p></div>
      <div className="grid gap-2 sm:grid-cols-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.askClarifying} onChange={(e) => set('askClarifying', e.target.checked)} className="accent-[var(--accent)]" />Ask clarifying questions when needed</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.useContext} onChange={(e) => set('useContext', e.target.checked)} className="accent-[var(--accent)]" />May use my saved context (memories)</label></div>
      {crop && <ImageCropper file={crop} round title="Crop avatar" outWidth={192} onCancel={() => setCrop(null)} onDone={(c) => { set('avatar', c.dataUrl); setCrop(null) }} />}
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <div className="flex justify-end gap-2"><Button type="button" onClick={onDone}>Cancel</Button><Button type="submit" variant="primary" disabled={!d.name.trim()}>{initial ? 'Save changes' : 'Create assistant'}</Button></div>
    </form>
  )
}

export function AssistantStudio() {
  const { assistants, loaded, defaultId, currentId } = useStudio(); const [edit, setEdit] = useState<CustomAssistant | 'new' | null>(null); const [err, setErr] = useState('')
  useEffect(() => { if (!loaded) void useStudio.getState().load() }, [loaded])
  const S = useStudio.getState(); const run = (p: Promise<unknown> | void) => Promise.resolve(p).then(() => setErr('')).catch((e) => setErr(errorText(e)))
  const live = edit && edit !== 'new' ? assistants.find((a) => a.id === edit.id) ?? null : null
  return (
    <section aria-label="My assistants" className="space-y-3" data-testid="studio">
      <div className="flex items-end justify-between gap-3"><div><h2 className="flex items-center gap-2 text-[17px] font-semibold"><Sparkles size={17} className="text-accent" />My assistants</h2><p className="text-sm text-muted">Create assistants with their own style and permissions. Bobo stays built in.</p></div><Button variant="primary" icon={<Plus size={15} />} onClick={() => setEdit('new')}>New</Button></div>
      <Card className="flex flex-wrap items-center gap-3 p-3.5"><Avatar a={{ avatar: '🫧', accent: '#c9a45a', name: 'Bobo' }} /><div className="min-w-[min(100%,11rem)] flex-1"><div className="font-semibold">Bobo <Badge tone="gold">Built in</Badge> {defaultId === BOBO_ID && <Badge tone="accent">Default</Badge>} {currentId === BOBO_ID && <Badge tone="good">Answering</Badge>}</div><div className="text-[12.5px] text-muted">Everything: rules, routines, people, notes, music, games.</div></div>
        <div className="flex gap-1"><Button size="sm" variant="ghost" icon={<Star size={14} />} disabled={defaultId === BOBO_ID} onClick={() => run(S.setDefault(BOBO_ID))}>Default</Button><Button size="sm" variant="ghost" disabled={currentId === BOBO_ID} onClick={() => run(S.use(BOBO_ID))}>Use</Button></div></Card>
      {assistants.map((a) => (
        <Card key={a.id} className={cx('flex flex-wrap items-center gap-3 p-3.5', !a.active && 'opacity-60')}>
          <Avatar a={a} /><div className="min-w-0 flex-1"><div className="font-semibold">{a.name} {defaultId === a.id && <Badge tone="accent">Default</Badge>} {currentId === a.id && <Badge tone="good">Answering</Badge>} {!a.active && <Badge>Off</Badge>}</div><div className="truncate text-[12.5px] text-muted">{a.description || tone(a)}</div><div className="text-[12px] text-muted">May use: {a.capabilities.length ? a.capabilities.map((c) => CAPABILITIES.find((x) => x.id === c)?.label).join(', ') : 'nothing'}</div></div>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" aria-label={`Use ${a.name}`} icon={<Check size={14} />} disabled={!a.active || currentId === a.id} onClick={() => run(S.use(a.id))}>Use</Button>
            <Button size="sm" variant="ghost" aria-label={`Make ${a.name} the default`} icon={<Star size={14} />} disabled={!a.active || defaultId === a.id} onClick={() => run(S.setDefault(a.id))} />
            <Button size="sm" variant="ghost" aria-label={a.active ? `Turn ${a.name} off` : `Turn ${a.name} on`} icon={<Power size={14} />} onClick={() => run(S.setActive(a.id, !a.active))} />
            <Button size="sm" variant="ghost" aria-label={`Edit ${a.name}`} icon={<Pencil size={14} />} onClick={() => setEdit(a)} />
            <Button size="sm" variant="ghost" aria-label={`Duplicate ${a.name}`} icon={<Copy size={14} />} onClick={() => run(S.duplicate(a.id))} />
            <Button size="sm" variant="ghost" aria-label={`Delete ${a.name}`} icon={<Trash2 size={14} />} onClick={() => { void askConfirm(`Delete the assistant “${a.name}”?`, { yes: 'Delete', danger: true }).then((ok) => { if (ok) void run(S.remove(a.id)) }) }} />
          </div></Card>))}
      {!assistants.length && <p className="rounded-2xl border border-dashed border-line p-4 text-center text-sm text-muted">No custom assistants yet. Start from a template like Life Coach or Study Helper.</p>}
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <p className="text-xs text-muted">Persona style (tone, language, instructions) shapes answers from an online AI provider, if you turned one on. Offline, the assistant still answers with its built-in rules, but its permissions always apply.</p>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'New assistant' : 'Edit assistant'} wide>{edit && (edit === 'new' || live) && <Editor key={edit === 'new' ? 'new' : edit.id} initial={edit === 'new' ? undefined : live ?? undefined} onDone={() => setEdit(null)} />}</Modal>
    </section>
  )
}
