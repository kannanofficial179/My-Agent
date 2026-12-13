import { useRef, useState, type FormEvent } from 'react'
import { Button, cx } from '@/components/ui'
import { Field, inputCls } from '@/pa/forms'
import { errorText } from '@/life/ui/common'
import { ImageCropper } from '@/components/ImageCropper'
import { DateList, type LabelledDate } from '@/components/DateList'
import { Camera, Trash2 } from 'lucide-react'
import { PersonAvatar } from './PersonAvatar'
import { usePeople } from '../store'
import { RELATIONSHIPS, type PersonProfile } from '../types'

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean)
const area = (label: string, v: string, set: (s: string) => void, hint: string) => <Field label={label}><textarea value={v} onChange={(e) => set(e.target.value)} rows={2} placeholder={hint} className={cx(inputCls, 'h-auto py-2')} aria-label={label} /></Field>

/** One line per item in the lists. Everything here is the user's own view and is stored as such. */
export function PersonForm({ initial, onDone }: { initial?: PersonProfile; onDone: (p?: PersonProfile) => void }) {
  const [name, setName] = useState(initial?.name ?? ''); const known = (RELATIONSHIPS as readonly string[]).includes(initial?.relationship ?? 'Friend')
  const [rel, setRel] = useState(known ? initial?.relationship ?? 'Friend' : 'Custom'); const [custom, setCustom] = useState(known ? '' : initial?.relationship ?? '')
  const [personality, setPersonality] = useState(initial?.personality ?? '')
  const [communication, setComm] = useState((initial?.communication ?? []).join('\n')); const [appreciates, setApp] = useState((initial?.appreciates ?? []).join('\n')); const [dislikes, setDis] = useState((initial?.dislikes ?? []).join('\n'))
  const [boundaries, setB] = useState((initial?.boundaries ?? []).join('\n')); const [interests, setI] = useState((initial?.interests ?? []).join('\n')); const [qualities, setQ] = useState((initial?.qualities ?? []).join('\n')); const [strengths, setS] = useState((initial?.strengths ?? []).join('\n'))
  const [patterns, setP] = useState((initial?.patterns ?? []).map((x) => x.text).join('\n')); const [notes, setNotes] = useState(initial?.notes ?? '')
  const [dates, setDates] = useState<LabelledDate[]>(initial?.dates ?? []); const [crop, setCrop] = useState<File | null>(null); const [gap, setGap] = useState(initial?.checkInDays ? String(initial.checkInDays) : '')
  const [photo, setPhoto] = useState<string | undefined>(initial?.photo); const file = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('')
    const filled = dates.filter((d) => d.label.trim() || d.date)
    if (filled.some((d) => !d.label.trim() || !d.date)) return setErr('Each important date needs a label and a date from the calendar.')
    const old = new Map((initial?.patterns ?? []).map((x) => [x.text, x]))
    const draft = { name, photo, relationship: rel === 'Custom' ? custom || 'Custom' : rel, personality, communication: lines(communication), appreciates: lines(appreciates), dislikes: lines(dislikes), boundaries: lines(boundaries), interests: lines(interests), qualities: lines(qualities), strengths: lines(strengths), notes,
      patterns: lines(patterns).map((t) => old.get(t) ?? { text: t, kind: 'observed' as const, at: Date.now() }), dates: filled.map((d) => ({ label: d.label.trim(), date: d.date })), checkInDays: Number(gap) || undefined }
    try { onDone(initial ? await usePeople.getState().update(initial.id, draft) : await usePeople.getState().add(draft)) } catch (x) { setErr(errorText(x)) }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => file.current?.click()} aria-label={photo ? 'Change photo' : 'Add a photo'} className="group relative shrink-0 rounded-full">
          <PersonAvatar name={name || '?'} photo={photo} size={72} />
          <span className="absolute -bottom-0.5 -right-0.5 grid h-7 w-7 place-items-center rounded-full bg-ink text-bg shadow ring-2 ring-bg transition group-hover:scale-105"><Camera size={14} /></span>
        </button>
        <div className="space-y-1.5 text-sm"><div className="font-medium">Photo (optional)</div>
          <div className="flex flex-wrap gap-2"><Button type="button" size="sm" icon={<Camera size={14} />} onClick={() => file.current?.click()}>{photo ? 'Change photo' : 'Upload photo'}</Button>{photo && <Button type="button" size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => setPhoto(undefined)}>Remove</Button>}</div>
          <p className="text-xs text-muted">Stays on this device. It is shrunk to a small square and never uploaded.</p></div>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden aria-label="Upload a photo of this person" onChange={(e) => { const f = e.target.files?.[0]; if (f) { if (/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) { setCrop(f); setErr('') } else setErr('Choose a PNG, JPEG, WebP or GIF picture.') } e.target.value = '' }} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name or nickname"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={inputCls} aria-label="Name" /></Field>
        <Field label="Relationship"><select value={rel} onChange={(e) => setRel(e.target.value)} className={inputCls} aria-label="Relationship">{RELATIONSHIPS.map((r) => <option key={r}>{r}</option>)}</select></Field>
        {rel === 'Custom' && <Field label="Relationship name"><input value={custom} onChange={(e) => setCustom(e.target.value)} className={inputCls} aria-label="Custom relationship" /></Field>}
      </div>
      <Field label="How you would describe them"><textarea value={personality} onChange={(e) => setPersonality(e.target.value)} rows={2} className={cx(inputCls, 'h-auto py-2')} placeholder="In your own words" aria-label="Description" /></Field>
      {area('How they like to communicate (one per line)', communication, setComm, 'direct, clear messages')}
      <div className="grid gap-3 sm:grid-cols-2">{area('They appreciate', appreciates, setApp, 'advance notice')}{area('They dislike', dislikes, setDis, 'public criticism')}</div>
      {area('Boundaries to respect', boundaries, setB, 'no work calls after 8 PM')}
      <div className="grid gap-3 sm:grid-cols-2">{area('Interests', interests, setI, '')}{area('Positive qualities', qualities, setQ, '')}</div>
      {area('Strengths', strengths, setS, '')}
      {area('Patterns you have noticed', patterns, setP, 'goes quiet when rushed')}
      <p className="-mt-2 text-xs text-muted">These are your observations, not facts about them. Edit or remove them whenever they stop being true.</p>
      <Field label="Important notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={cx(inputCls, 'h-auto py-2')} aria-label="Notes" /></Field>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Important dates"><DateList value={dates} onChange={setDates} /></Field>
        <Field label="Remind me to check in every (days, optional)"><input inputMode="numeric" value={gap} onChange={(e) => setGap(e.target.value.replace(/\D/g, ''))} className={inputCls} placeholder="14" aria-label="Check-in days" /></Field></div>
      {crop && <ImageCropper file={crop} round title="Crop photo" outWidth={256} onCancel={() => setCrop(null)} onDone={(c) => { setPhoto(c.dataUrl); setCrop(null) }} />}
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <div className="flex justify-end gap-2"><Button type="button" onClick={() => onDone()}>Cancel</Button><Button type="submit" variant="primary" disabled={!name.trim()}>{initial ? 'Save changes' : 'Add person'}</Button></div>
    </form>
  )
}
