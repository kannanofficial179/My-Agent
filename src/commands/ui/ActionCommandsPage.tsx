import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, FlaskConical, Plus, RotateCcw, Search, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui'
import { ConfirmModal } from '@/games/shared/ui'
import { Section, Switch, fieldClass } from '@/settings/kit'
import { CATEGORIES, commands, type CommandDef } from '../catalog'
import { normalize } from '../match'
import { availability, preview, type Preview } from '../run'
import { useCommands, type Change } from '../store'

type Conflict = Extract<Change, { reason: 'conflict' }>
type Pending = { kind: 'primary' | 'alt'; phrase: string; conflict: Conflict }

const fmt = (t?: number) => (t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Never changed')

function Editor({ def }: { def: CommandDef }) {
  const { cfg, setPrimary, addAlt, removeAlt, resetOne } = useCommands()
  const o = cfg[def.id]
  const [primary, setPrim] = useState(o?.primary ?? '')
  const [alt, setAlt] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [clash, setClash] = useState<Pending | null>(null)
  const [test, setTest] = useState('')
  const [result, setResult] = useState<Preview | null>(null)
  useEffect(() => setPrim(o?.primary ?? ''), [o?.primary])

  const apply = async (kind: 'primary' | 'alt', phrase: string, replace = false) => {
    const r = kind === 'primary' ? await setPrimary(def.id, phrase.trim() || null, { replace }) : await addAlt(def.id, phrase, { replace })
    if (r.ok) { setMsg(kind === 'primary' ? 'Saved. It works right away.' : 'Added. It works right away.'); setClash(null); if (kind === 'alt') setAlt('') }
    else if (r.reason === 'conflict') { setClash({ kind, phrase, conflict: r }); setMsg(null) }
    else { setMsg(r.message); setClash(null) }
  }
  const a = availability(def)

  return (
    <div className="space-y-4 border-t border-line px-4 pb-4 pt-3" data-testid={`cmd-editor-${def.id}`}>
      <p className="text-[13px] text-ink-2">{def.description}</p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-[12.5px] sm:grid-cols-2">
        <div className="flex gap-2"><dt className="text-ink-2">Default phrase</dt><dd className="font-medium">{def.default ? `“${def.default}”` : '—'}</dd></div>
        <div className="flex gap-2"><dt className="text-ink-2">Action ID</dt><dd className="font-mono text-[12px]">{def.id}</dd></div>
        <div className="flex gap-2"><dt className="text-ink-2">Last changed</dt><dd>{fmt(o?.modifiedAt)}</dd></div>
        {def.takes && <div className="flex gap-2"><dt className="text-ink-2">Then say</dt><dd>{def.takes}</dd></div>}
      </dl>

      <label className="block">
        <span className="mb-1 block text-[13px] font-medium">Your phrase</span>
        <span className="flex gap-2">
          <input className={fieldClass} value={primary} maxLength={60} placeholder={def.default ? `Default: ${def.default}` : 'Type a phrase'} aria-label={`Custom phrase for ${def.name}`}
            onChange={(e) => { setPrim(e.target.value); setMsg(null); setClash(null) }} onKeyDown={(e) => e.key === 'Enter' && void apply('primary', primary)} />
          <Button size="sm" variant="soft" onClick={() => void apply('primary', primary)}>Save</Button>
        </span>
        <span className="mt-1 block text-[12px] text-ink-2">It replaces the default. Anything you say after it becomes the details, e.g. “{primary.trim() || def.default || 'your phrase'} …”. Works in English, Tamil or Thanglish.</span>
      </label>

      <div>
        <span className="mb-1 block text-[13px] font-medium">Other phrases that do the same</span>
        <ul className="mb-2 flex flex-wrap gap-2">
          {(o?.alts ?? []).map((p) => (
            <li key={p} className="flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1 text-[13px]">
              {p}<button aria-label={`Remove ${p}`} className="grid h-6 w-6 place-items-center rounded-full hover:bg-black/5" onClick={() => void removeAlt(def.id, p)}><X size={13} /></button>
            </li>
          ))}
          {!o?.alts.length && <li className="text-[12.5px] text-ink-2">None yet.</li>}
        </ul>
        <span className="flex gap-2">
          <input className={fieldClass} value={alt} maxLength={60} placeholder="Add another phrase" aria-label={`Add another phrase for ${def.name}`}
            onChange={(e) => { setAlt(e.target.value); setMsg(null); setClash(null) }} onKeyDown={(e) => e.key === 'Enter' && alt.trim() && void apply('alt', alt)} />
          <Button size="sm" variant="soft" icon={<Plus size={14} />} disabled={!alt.trim()} onClick={() => void apply('alt', alt)}>Add</Button>
        </span>
      </div>

      {clash && (
        <div role="alert" className="rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-[13px] text-amber-900" data-testid="cmd-conflict">
          <p><b>“{clash.phrase}”</b> already belongs to <b>{clash.conflict.with.name}</b>.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {clash.conflict.with.replaceable
              ? <Button size="sm" variant="soft" onClick={() => void apply(clash.kind, clash.phrase, true)}>Replace — use it here instead</Button>
              : <span className="text-[12.5px]">That one is built in, so it can’t be taken. Choose a different phrase.</span>}
            <Button size="sm" variant="ghost" onClick={() => { setClash(null); if (clash.kind === 'alt') setAlt('') }}>Cancel</Button>
          </div>
        </div>
      )}
      {msg && <p role="status" className="text-[12.5px] text-ink-2" data-testid="cmd-msg">{msg}</p>}

      <div className="rounded-xl bg-surface-2 p-3">
        <span className="mb-1 flex items-center gap-1.5 text-[13px] font-medium"><FlaskConical size={14} /> Test command</span>
        <span className="flex gap-2">
          <input className={fieldClass} value={test} placeholder={`Try: ${(o?.primary || def.default || 'your phrase')} …`} aria-label={`Test a command for ${def.name}`}
            onChange={(e) => { setTest(e.target.value); setResult(null) }} onKeyDown={(e) => e.key === 'Enter' && setResult(preview(test))} />
          <Button size="sm" variant="soft" onClick={() => setResult(preview(test))}>Test</Button>
        </span>
        <p className="mt-1 text-[12px] text-ink-2">Only shows what would happen. Nothing is run, saved or sent.</p>
        {result && (
          <div className="mt-2 space-y-0.5 text-[13px]" data-testid="cmd-test-result">
            {result.kind === 'none' && <p>No command matches. Bobo would treat this as an ordinary message.</p>}
            {result.kind === 'conflict' && <><p>More than one command matches, so Bobo would ask which you meant:</p><ul className="list-disc pl-5">{result.options.map((x) => <li key={x.id}>{x.name} (“{x.phrase}”)</li>)}</ul></>}
            {result.kind === 'hit' && (
              <>
                <p><b>Action:</b> {result.name} <span className="font-mono text-[11.5px] text-ink-2">{result.id}</span></p>
                <p><b>Trigger:</b> “{result.trigger}” {result.custom ? '(yours)' : '(default)'}</p>
                <p><b>Details:</b> {result.rest ? `“${result.rest}”` : 'none'}</p>
                <p><b>Would:</b> {result.summary}</p>
                {result.destination && <p><b>Goes to:</b> {result.destination}</p>}
                <p><b>Available:</b> {result.available ? 'Yes' : `No — ${result.why}`}</p>
                {result.also.length > 0 && <p className="text-ink-2">Also close: {result.also.map((x) => x.name).join(', ')}</p>}
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between">
        <span className="text-[12px] text-ink-2">{a.ok ? 'Available' : a.why}</span>
        <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} disabled={!o} onClick={() => { void resetOne(def.id); setMsg('Back to the default.') }}>Reset this command</Button>
      </div>
    </div>
  )
}

function Item({ def, open, onToggle }: { def: CommandDef; open: boolean; onToggle: () => void }) {
  const o = useCommands((s) => s.cfg[def.id])
  const setEnabled = useCommands((s) => s.setEnabled)
  const on = o?.enabled !== false
  const trigger = o?.primary || def.default
  return (
    <li className="rounded-2xl border border-line bg-bg" data-testid={`cmd-${def.id}`}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button className="flex min-h-11 flex-1 items-center gap-3 text-left" aria-expanded={open} onClick={onToggle}>
          <span className="min-w-0 flex-1">
            <span className={'block truncate text-[14px] font-medium ' + (on ? '' : 'text-ink-2 line-through')}>{def.name}</span>
            <span className="block truncate text-[12.5px] text-ink-2">
              {trigger ? <>“{trigger}”</> : 'No phrase yet'}
              {o?.primary && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-ink">custom</span>}
              {!!o?.alts.length && <span className="ml-2">+{o.alts.length} more</span>}
            </span>
          </span>
          <ChevronDown size={16} className={'shrink-0 text-ink-2 transition ' + (open ? 'rotate-180' : '')} />
        </button>
        <Switch checked={on} onChange={(v) => void setEnabled(def.id, v)} label={`${def.name} enabled`} />
      </div>
      {open && <Editor def={def} />}
    </li>
  )
}

export function ActionCommandsPage() {
  const load = useCommands((s) => s.load)
  const cfg = useCommands((s) => s.cfg)
  const resetAll = useCommands((s) => s.resetAll)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string>('All')
  const [openId, setOpenId] = useState<string | null>(null)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [confirm, setConfirm] = useState(false)
  useEffect(() => { void load() }, [load])

  const all = useMemo(() => commands(), [])
  const changed = Object.keys(cfg).length
  const shown = useMemo(() => {
    const n = normalize(q)
    return all.filter((d) => (cat === 'All' || d.category === cat) &&
      (!n || normalize([d.name, d.description, d.default, d.id, cfg[d.id]?.primary ?? '', ...(cfg[d.id]?.alts ?? [])].join(' ')).includes(n)))
  }, [all, q, cat, cfg])
  const groups = CATEGORIES.map((c) => [c, shown.filter((d) => d.category === c)] as const).filter(([, l]) => l.length)

  return (
    <div className="space-y-6" data-testid="action-commands">
      <Section title="Action Commands" icon={Sparkles}
        description="Choose the words that start each thing Bobo can do. Your phrase works in typing and voice, in English, Tamil or Thanglish, and anything you say after it becomes the details."
        footer="Every command here is something Hobbay can really do today. New abilities appear in “Other modules” by themselves.">
        <div className="space-y-3 p-4">
          <label className="relative block">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-2" />
            <input className={fieldClass + ' pl-9'} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search commands, phrases or categories" aria-label="Search commands" />
          </label>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Categories">
            {['All', ...CATEGORIES].map((c) => {
              const count = c === 'All' ? all.length : all.filter((d) => d.category === c).length
              if (!count) return null
              return <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
                className={'min-h-9 rounded-full px-3 text-[13px] transition ' + (cat === c ? 'bg-ink text-bg' : 'bg-surface-2 text-ink-2 hover:text-ink')}>{c} <span className="opacity-70">{count}</span></button>
            })}
          </div>
          <div className="flex items-center justify-between text-[12.5px] text-ink-2">
            <span>{shown.length} command{shown.length === 1 ? '' : 's'}{changed ? ` · ${changed} customised` : ''}</span>
            <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} disabled={!changed} onClick={() => setConfirm(true)}>Reset all</Button>
          </div>
        </div>
      </Section>

      {groups.length === 0 && <p className="px-2 text-[14px] text-ink-2">No command matches “{q}”.</p>}
      {groups.map(([c, list]) => {
        const shut = closed.has(c) && !q
        return (
          <section key={c} aria-label={c}>
            <button className="mb-2 flex min-h-10 w-full items-center justify-between px-1 text-left" aria-expanded={!shut}
              onClick={() => setClosed((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n })}>
              <span className="text-[13px] font-semibold uppercase tracking-wide text-ink-2">{c} <span className="font-normal">· {list.length}</span></span>
              <ChevronDown size={16} className={'text-ink-2 transition ' + (shut ? '-rotate-90' : '')} />
            </button>
            {!shut && <ul className="space-y-2">{list.map((d) => <Item key={d.id} def={d} open={openId === d.id} onToggle={() => setOpenId(openId === d.id ? null : d.id)} />)}</ul>}
          </section>
        )
      })}

      <ConfirmModal open={confirm} title="Reset all commands?" body="Every custom phrase goes back to its default and every command is switched on again."
        confirm="Reset all" danger onConfirm={() => { void resetAll(); setConfirm(false) }} onClose={() => setConfirm(false)} />
    </div>
  )
}
