import { askConfirm } from '../../components/Dialogs'
import { useEffect, useMemo, useState } from 'react'
import { CalendarHeart, Lock, MessageCircle, Pencil, Plus, Search, Trash2, UsersRound, X } from 'lucide-react'
import { Badge, Button, Card, Empty, Modal, Segmented } from '@/components/ui'
import { usePagePublish } from '@/agent/page/context'
import { dateKey } from '@/pa/logic'
import { checkInDue, guidance, HEDGE, summary, upcomingDates } from '../logic'
import { usePeople } from '../store'
import type { PersonNote } from '../types'
import { errorText } from '@/life/ui/common'
import { PersonForm } from './PersonForm'
import { PersonAvatar } from './PersonAvatar'

const KIND: Record<PersonNote['kind'], string> = { interaction: 'Interaction', reflection: 'Reflection', preparation: 'Preparation' }

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const p = usePeople((s) => s.people.find((x) => x.id === id)); const notes = usePeople((s) => s.notes)
  const [topic, setTopic] = useState<'general' | 'difficult' | 'feedback' | 'ask'>('general'); const [edit, setEdit] = useState(false)
  const [kind, setKind] = useState<PersonNote['kind']>('interaction'); const [text, setText] = useState(''); const [err, setErr] = useState('')
  const mine = useMemo(() => notes.filter((n) => n.personId === id).sort((a, b) => b.at - a.at), [notes, id])
  if (!p) return null
  if (edit) return <PersonForm initial={p} onDone={() => setEdit(false)} />
  const P = usePeople.getState(); const secs = guidance(p, topic)
  return (
    <div className="space-y-5">
      {p.photo && <PersonAvatar name={p.name} photo={p.photo} size={88} />}
      <div className="space-y-1 text-sm">{summary(p).slice(1).map((l) => <p key={l}>{l}</p>)}{p.patterns.length > 0 && <div><div className="mt-2 text-[13px] font-medium">Patterns you noticed <Badge>your observations</Badge></div><ul className="mt-1 space-y-1">{p.patterns.map((x) => <li key={x.text} className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-1.5"><span>{x.text}</span><button aria-label={`Remove “${x.text}”`} onClick={() => void P.update(p.id, { patterns: p.patterns.filter((y) => y !== x) })} className="text-muted hover:text-ink"><X size={14} /></button></li>)}</ul></div>}</div>
      <section className="space-y-3 rounded-2xl border border-line bg-surface-2/50 p-4" aria-label="Communication guidance">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-medium"><MessageCircle size={16} />Communication guidance</h3>
          <Segmented label="Guidance for" value={topic} onChange={setTopic} options={[{ value: 'general', label: 'In general' }, { value: 'difficult', label: 'Difficult talk' }, { value: 'feedback', label: 'Feedback' }, { value: 'ask', label: 'A request' }]} /></div>
        {secs.map((s) => <div key={s.title}><div className="text-[13px] font-medium">{s.title}</div><ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{s.items.map((i) => <li key={i}>{i}</li>)}</ul></div>)}
        <p className="text-xs text-muted">{HEDGE}</p>
      </section>
      <div className="flex flex-wrap gap-2"><Button size="sm" icon={<Pencil size={14} />} onClick={() => setEdit(true)}>Edit profile</Button>
        <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => { void askConfirm(`Delete ${p.name}’s profile?`, { body: `Its ${mine.length} note${mine.length === 1 ? '' : 's'} go too. This can’t be undone.`, yes: 'Delete', danger: true }).then((ok) => { if (ok) void P.remove(p.id).then(onClose).catch((e) => setErr(errorText(e))) }) }}>Delete</Button></div>
      <section className="space-y-2" aria-label="Notes"><h3 className="font-medium">Notes and reflections</h3>
        <div className="flex flex-wrap gap-2"><Segmented label="Note type" value={kind} onChange={setKind} options={(Object.keys(KIND) as PersonNote['kind'][]).map((k) => ({ value: k, label: KIND[k] }))} /></div>
        <div className="flex gap-2"><input value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === 'preparation' ? 'What do you want to say or ask?' : kind === 'reflection' ? 'How did it go? What would you do differently?' : 'What happened?'} aria-label="New note" className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 text-sm outline-none focus:border-accent" />
          <Button variant="primary" disabled={!text.trim()} onClick={() => P.addNote(p.id, kind, text).then(() => { setText(''); setErr('') }).catch((e) => setErr(errorText(e)))}>Save</Button></div>
        {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        {mine.length ? <ul className="max-h-52 space-y-1 overflow-auto pr-1">{mine.map((n) => <li key={n.id} className="flex items-start justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-[13px]"><span><Badge>{KIND[n.kind]}</Badge> <span className="text-muted">{n.date}</span><br />{n.text}</span><button aria-label="Delete note" onClick={() => { void askConfirm('Delete this note?', { body: 'This can’t be undone.', yes: 'Delete', danger: true }).then((ok) => { if (ok) void P.removeNote(n.id) }) }} className="-mr-2 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:text-ink"><X size={14} /></button></li>)}</ul> : <p className="text-sm text-muted">Nothing yet. A short note after an important conversation helps you see what works.</p>}
      </section>
    </div>
  )
}

export function PeopleTab() {
  const people = usePeople((s) => s.people), notes = usePeople((s) => s.notes), loaded = usePeople((s) => s.loaded)
  const [q, setQ] = useState(''); const [openId, setOpen] = useState<string | null>(null); const [adding, setAdding] = useState(false)
  useEffect(() => { if (!loaded) void usePeople.getState().load() }, [loaded])
  const open = people.find((p) => p.id === openId)
  usePagePublish('people', open ? { entity: { type: 'person', id: open.id, name: open.name } } : null)
  const today = dateKey(new Date())
  const shown = people.filter((p) => !q.trim() || `${p.name} ${p.relationship}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name))
  const soon = people.flatMap((p) => upcomingDates(p, today, 14).map((d) => ({ p, ...d }))).sort((a, b) => a.inDays - b.inDays)
  const due = people.filter((p) => checkInDue(p, Math.max(0, ...notes.filter((n) => n.personId === p.id).map((n) => n.at))))
  return (
    <div className="space-y-6" data-testid="people-tab">
      <Card className="flex items-start gap-3 p-4"><Lock size={18} className="mt-0.5 shrink-0 text-accent" /><p className="text-sm text-muted"><b className="text-ink">Private to this device.</b> Profiles are what you write about people you know. They stay on this device, are left out of the cloud copy, and Hobbay never collects anything about anyone. They are your observations, so you can change them any time.</p></Card>
      {(soon.length > 0 || due.length > 0) && <Card className="space-y-1.5 p-4 text-sm"><h3 className="flex items-center gap-2 font-medium"><CalendarHeart size={16} />Coming up</h3>{soon.map((d) => <p key={d.p.id + d.label}>{d.p.name}: {d.label} {d.inDays === 0 ? 'is today' : `in ${d.inDays} day${d.inDays === 1 ? '' : 's'}`}</p>)}{due.map((p) => <p key={p.id} className="text-muted">It’s been a while since you noted anything about {p.name}. Check in?</p>)}</Card>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-52 flex-1 sm:max-w-xs"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className="h-10 w-full rounded-full border border-line bg-surface-2 pl-9 pr-3 text-sm outline-none focus:border-accent" /></div>
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>Add person</Button>
      </div>
      {shown.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{shown.map((p) => (
        <button key={p.id} onClick={() => setOpen(p.id)} className="card flex items-center gap-3 p-4 text-left transition hover:-translate-y-0.5 motion-reduce:hover:translate-y-0" aria-label={`Open ${p.name}`}>
          <PersonAvatar name={p.name} photo={p.photo} />
          <div className="min-w-0"><div className="line-clamp-2 break-words font-semibold">{p.name}</div><div className="text-[12.5px] text-muted">{p.relationship}{notes.filter((n) => n.personId === p.id).length ? ` · ${notes.filter((n) => n.personId === p.id).length} notes` : ''}</div>{p.personality && <div className="truncate text-[12.5px] text-muted">{p.personality}</div>}</div>
        </button>))}</div>
        : <Empty icon={<UsersRound size={28} />} title={people.length ? 'No one matches that' : 'No profiles yet'}>{people.length ? 'Try a different name.' : 'Add someone you want to understand or communicate with better. Write what you’ve noticed, and Hobbay will turn it into practical suggestions. You can also ask Bobo: “Create a profile for Rahul.”'}</Empty>}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add person" wide><PersonForm onDone={(p) => { setAdding(false); if (p) setOpen(p.id) }} /></Modal>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `${open.name} · ${open.relationship}` : 'Person'} wide>{open && <Detail id={open.id} onClose={() => setOpen(null)} />}</Modal>
    </div>
  )
}
