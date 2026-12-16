import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Check, Dices, LayoutDashboard, ListTodo, Music, Pipette, Play, Bell, Heart, Star, type LucideIcon } from 'lucide-react'
import { Button, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { saveSettings } from '@/settings/save'
import { ACCENTS, DEFAULT_PERSONAL, SURFACES, clean, isDefault, previewVars, resolveTheme, tokens, type Mode, type Personalization } from './engine'

const iconLook = (style: Personalization['iconStyle']): CSSProperties =>
  style === 'filled' ? { fill: 'currentColor', fillOpacity: 0.2, strokeWidth: 2 } : { fill: 'none', strokeWidth: style === 'bold' ? 2.4 : style === 'light' ? 1.35 : 2 }
const buttonRadius = (p: Personalization) => (p.buttons === 'pill' ? 999 : p.buttons === 'rounded' ? 12 : 4)
const iconRadius = (shape: Personalization['iconShape']) => (shape === 'rounded' ? '30%' : shape === 'square' ? 6 : '999px')

/** A small sample of the app wearing the draft. Nothing here is a real control. */
function Preview({ draft, mode }: { draft: Personalization; mode: Mode }) {
  const t = tokens(draft, mode)
  const icon = iconLook(draft.iconStyle)
  const card = 20 * draft.corners
  const softButton: CSSProperties = draft.style === 'outline'
    ? { background: 'transparent', border: '1px solid color-mix(in srgb, var(--ink) 24%, transparent)' }
    : { background: 'var(--surface-2)', boxShadow: draft.style === 'glass' ? 'inset 0 1px 0 rgb(255 255 255 / 0.25), 0 4px 14px rgb(0 0 0 / 0.08)' : 'none' }
  const nav: [LucideIcon, string][] = [[LayoutDashboard, 'Home'], [Dices, 'Games'], [Music, 'Music'], [ListTodo, 'Tasks']]
  return (
    <figure aria-label="Preview" data-testid="theme-preview" className="m-0 overflow-hidden border border-line shadow-lg transition-colors duration-300" style={{ ...previewVars(t), background: 'var(--bg)', color: 'var(--ink)', borderRadius: card + 6 } as CSSProperties}>
      <div className="space-y-2.5 p-3">
        <div className="flex items-center gap-2.5 p-3 transition-all duration-300" style={{ background: 'var(--surface)', borderRadius: card, border: '1px solid var(--line)' }}>
          <span className="grid shrink-0 place-items-center transition-all duration-300" style={{ width: 38, height: 38, borderRadius: iconRadius(draft.iconShape), background: 'color-mix(in srgb, var(--accent) 16%, transparent)', color: 'var(--accent)' }}><Bell size={18} style={icon} /></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold">A card title</span><span className="block truncate text-[12px]" style={{ color: 'var(--muted)' }}>Supporting text, with an <span style={{ color: 'var(--accent)' }}>accent link</span></span></span>
          {[Heart, Star].map((I, i) => <span key={i} className="grid shrink-0 place-items-center transition-all duration-300" style={{ width: 34, height: 34, borderRadius: iconRadius(draft.iconShape), ...softButton }}><I size={16} style={icon} /></span>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium">
          <span className="inline-flex h-8 items-center gap-1.5 px-3.5 transition-all duration-300" style={{ borderRadius: buttonRadius(draft), background: draft.primary === 'accent' ? 'var(--accent)' : 'var(--ink)', color: draft.primary === 'accent' ? 'var(--on-accent)' : 'var(--bg)' }}><Play size={13} style={icon} />Primary</span>
          <span className="inline-flex h-8 items-center px-3.5 transition-all duration-300" style={{ borderRadius: buttonRadius(draft), ...softButton }}>Secondary</span>
          <span className="inline-flex h-8 items-center gap-1 px-3 transition-all duration-300" style={{ borderRadius: buttonRadius(draft), background: 'var(--accent)', color: 'var(--on-accent)' }}><Check size={13} />Active</span>
          <span className="h-8 min-w-[90px] flex-1 border px-3 leading-8 transition-all duration-300" style={{ borderRadius: 12 * draft.corners, borderColor: 'var(--line)', color: 'var(--muted)' }}>A field</span>
        </div>
        <div className="grid grid-cols-4 p-1 transition-all duration-300" style={{ background: 'var(--glass-strong)', borderRadius: card + 4, border: '1px solid var(--line)' }}>
          {nav.map(([I, label], i) => <span key={label} className="flex flex-col items-center gap-0.5 py-1 text-[10px] font-medium" style={i === 0 ? { background: 'color-mix(in srgb, var(--accent) 16%, transparent)', color: 'var(--accent)', borderRadius: card } : { color: 'var(--muted)' }}><I size={18} style={icon} />{label}</span>)}
        </div>
      </div>
    </figure>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <div className="py-3.5"><h3 className="mb-2.5 text-[13px] font-semibold text-muted">{title}</h3>{children}</div>
}

/** One choice out of a few, each shown as what it looks like. */
function Picks<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; name: string; sample: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2.5">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)} className="group flex w-[68px] flex-col items-center gap-1.5 text-[11.5px] font-medium !border-0 !bg-transparent !bg-none !shadow-none">
          <span className={cx('grid h-12 w-12 place-items-center rounded-full transition duration-200 group-active:scale-90', o.value === value ? 'ring-2 ring-[var(--ink)] ring-offset-2 ring-offset-[var(--bg)]' : 'ring-1 ring-[var(--line)]')}>{o.sample}</span>
          <span className={cx('text-center leading-tight', o.value === value ? 'text-ink' : 'text-muted')}>{o.name}</span>
        </button>
      ))}
    </div>
  )
}

export function PersonalizePanel() {
  const theme = useApp((s) => s.settings.theme)
  const stored = useApp((s) => s.settings.personal)
  const saved = clean(stored)
  const savedKey = JSON.stringify(saved)
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(JSON.parse(savedKey) as Personalization), [savedKey])
  const change = (p: Partial<Personalization>) => setDraft((d) => clean({ ...d, ...p }))
  const dirty = JSON.stringify(draft) !== savedKey
  const mode = resolveTheme(theme)
  const colourOf = (p: Partial<Personalization>) => tokens(clean({ ...draft, ...p }), mode)
  const dot = (background: string) => <span aria-hidden className="block h-9 w-9 rounded-full shadow-inner" style={{ background }} />
  const shape = (radius: number | string) => <span aria-hidden className="block h-7 w-7 bg-[var(--accent)]" style={{ borderRadius: radius }} />

  return (
    <section aria-labelledby="personalize-title" className="set-in">
      <h2 id="personalize-title" className="mb-2 px-1 text-[17px] font-semibold tracking-tight">Make it yours</h2>
      <div className="sticky top-2 z-20"><Preview draft={draft} mode={mode} /></div>

      <div className="divide-y divide-line px-1">
        <Group title="Accent colour">
          <Picks label="Accent colour" value={draft.accent} onChange={(accent) => change({ accent })} options={[
            ...ACCENTS.map((a) => ({ value: a.id, name: a.name, sample: dot(a[mode]) })),
            { value: 'custom' as const, name: 'Custom', sample: <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full text-white" style={{ background: draft.accent === 'custom' ? draft.custom : 'conic-gradient(#e5484d, #f5a524, #30a46c, #0091ff, #8e4ec6, #e5484d)' }}><Pipette size={15} /></span> },
          ]} />
          {draft.accent === 'custom' && (
            <label className="mt-3 flex items-center gap-3 text-sm">Pick your colour
              <input type="color" aria-label="Custom colour" value={draft.custom} onChange={(e) => change({ custom: e.target.value })} className="h-10 w-16 cursor-pointer rounded-lg border border-line bg-transparent p-1" />
              <span className="tabular-nums text-muted">{draft.custom}</span>
            </label>
          )}
          {draft.accent === 'custom' && colourOf({}).accent !== draft.custom && <p className="mt-2 text-[12.5px] text-muted">Shown a little {mode === 'dark' ? 'lighter' : 'darker'} so text stays readable on this background.</p>}
        </Group>

        <Group title="Background & surfaces">
          <Picks label="Background" value={draft.surface} onChange={(surface) => change({ surface })} options={SURFACES.map((x) => ({ value: x.id, name: x.name, sample: (() => { const v = previewVars(colourOf({ surface: x.id })); return <span aria-hidden className="block h-9 w-9 rounded-full ring-1 ring-[var(--line)]" style={{ background: `linear-gradient(135deg, ${v['--bg']} 50%, ${v['--surface-3']} 50%)` }} /> })() }))} />
        </Group>

        <Group title="Button shape">
          <Picks label="Button shape" value={draft.buttons} onChange={(buttons) => change({ buttons })} options={[{ value: 'pill', name: 'Rounded', sample: shape(999) }, { value: 'rounded', name: 'Slightly rounded', sample: shape(9) }, { value: 'square', name: 'Square', sample: shape(3) }]} />
        </Group>

        <Group title="Button style">
          <Picks label="Button style" value={draft.style} onChange={(style) => change({ style })} options={[
            { value: 'glass', name: 'Glass', sample: <span aria-hidden className="block h-7 w-7 rounded-lg bg-surface-3 shadow-md" style={{ backgroundImage: 'linear-gradient(180deg, rgb(255 255 255 / 0.55), transparent)' }} /> },
            { value: 'flat', name: 'Flat', sample: <span aria-hidden className="block h-7 w-7 rounded-lg bg-surface-3" /> },
            { value: 'outline', name: 'Outline', sample: <span aria-hidden className="block h-7 w-7 rounded-lg border-2 border-[var(--ink)]" /> },
          ]} />
        </Group>

        <Group title="Main button colour">
          <Picks label="Main button colour" value={draft.primary} onChange={(primary) => change({ primary })} options={[{ value: 'ink', name: 'Ink', sample: dot('var(--ink)') }, { value: 'accent', name: 'Accent', sample: dot(colourOf({}).accent) }]} />
        </Group>

        <Group title="Corner radius">
          <div className="flex items-center gap-3 text-[12.5px] text-muted">
            <span>Sharp</span>
            <input type="range" aria-label="Corner radius" min={0} max={1.6} step={0.1} value={draft.corners} onChange={(e) => change({ corners: Number(e.target.value) })} className="h-8 min-w-0 flex-1 accent-[var(--accent)]" />
            <span>Round</span>
          </div>
        </Group>

        <Group title="Icon style">
          <Picks label="Icon style" value={draft.iconStyle} onChange={(iconStyle) => change({ iconStyle })} options={(['outline', 'light', 'bold', 'filled'] as const).map((v) => ({ value: v, name: { outline: 'Outline', light: 'Thin', bold: 'Bold', filled: 'Filled' }[v], sample: <Heart size={22} style={iconLook(v)} /> }))} />
        </Group>

        <Group title="Icon shape">
          <Picks label="Icon shape" value={draft.iconShape} onChange={(iconShape) => change({ iconShape })} options={(['hobbay', 'circle', 'rounded', 'square'] as const).map((v) => ({
            value: v, name: { hobbay: 'Hobbay', circle: 'Circle', rounded: 'Rounded', square: 'Square' }[v],
            sample: <span aria-hidden className="grid h-9 w-9 place-items-center bg-surface-3" style={{ borderRadius: v === 'hobbay' ? 12 : iconRadius(v) }}><Star size={16} /></span>,
          }))} />
        </Group>
      </div>

      <div className="sticky bottom-[calc(84px+var(--dock,0px)+env(safe-area-inset-bottom))] z-20 mt-2 flex flex-wrap items-center gap-2 lg:bottom-4">
        {dirty && <span className="glass glass-strong set-in flex flex-1 flex-wrap items-center gap-2 rounded-2xl p-2">
          <span role="status" className="min-w-0 flex-1 px-2 text-[13px] text-muted">Preview only until you apply.</span>
          <Button onClick={() => setDraft(saved)}>Discard</Button>
          <Button variant="primary" onClick={() => void saveSettings({ personal: draft })}>Apply</Button>
        </span>}
      </div>
      {!dirty && !isDefault(saved) && <Button onClick={() => void saveSettings({ personal: DEFAULT_PERSONAL })}>Reset to Hobbay default</Button>}
    </section>
  )
}
