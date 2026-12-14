import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, BarChart3, Bell, BookOpen, Brain, Check, Eye, Heart, ListTodo, Moon, Music, RotateCcw, Search, Sparkles, Sunrise, Target, Timer, Trash2, type LucideIcon } from 'lucide-react'
import { Badge, Button, Card, Empty, cx } from '@/components/ui'
import { askConfirm } from '@/components/Dialogs'
import { useApp } from '@/store/app'
import { capability } from '../capabilities'
import { engine } from '../engine'
import { describeTrigger } from '../schedule'
import { TEMPLATES, TEMPLATE_CATEGORIES, complexity, fromTemplate, usesAi, type Template, type TemplateCategory } from '../templates'
import { MiniFlow } from './MiniFlow'
import { inputClass } from './shared'

const ICONS: Record<string, LucideIcon> = { sunrise: Sunrise, moon: Moon, list: ListTodo, chart: BarChart3, rotate: RotateCcw, book: BookOpen, target: Target, bell: Bell, sparkles: Sparkles, check: Check, alert: AlertTriangle, heart: Heart, timer: Timer, music: Music, brain: Brain }
type Sort = 'recommended' | 'name' | 'short' | 'long' | 'simple'
const RANK = { Simple: 0, Moderate: 1, Advanced: 2 }
const SORTS: Record<Sort, (a: Template, b: Template) => number> = {
  recommended: () => 0, name: (a, b) => a.name.localeCompare(b.name), short: (a, b) => a.steps.length - b.steps.length, long: (a, b) => b.steps.length - a.steps.length, simple: (a, b) => RANK[complexity(a)] - RANK[complexity(b)],
}
const matches = (t: Template, q: string) => !q || `${t.name} ${t.description} ${t.categories.join(' ')} ${t.steps.map((s) => s.label ?? capability(s.action)?.label ?? '').join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())

function TemplateCard({ t, selected, onSelect }: { t: Template; selected: boolean; onSelect: () => void }) {
  const nav = useNavigate()
  const patch = useApp((s) => s.patchSettings)
  const [hover, setHover] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  const Icon = ICONS[t.icon] ?? Sparkles
  const use = async () => {
    setBusy(true)
    const w = fromTemplate(t); const r = await engine.save(w)
    if (r.ok) nav(`/workflows/${w.id}`); else { setError(r.errors.join(' ')); setBusy(false) }
  }
  const remove = async () => {
    if (await askConfirm(`Delete the template “${t.name}”?`, { body: 'Automations already made from it are not affected.', yes: 'Delete', danger: true })) await patch({ savedTemplates: (useApp.getState().settings.savedTemplates ?? []).filter((x) => x.id !== t.id) })
  }
  return (
    <Card data-testid="template-card" data-selected={selected || undefined} onClick={onSelect} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}
      className={cx('wf-card flex min-w-0 flex-col gap-3 p-4', selected && 'wf-selected')}>
      <div className="flex items-start gap-3">
        <span className="tint t-chess grid h-10 w-10 shrink-0 place-items-center rounded-xl"><Icon size={19} strokeWidth={1.75} /></span>
        <div className="min-w-0 flex-1"><h3 className="text-[15px] font-semibold leading-snug">{t.name}</h3><div className="truncate text-[11.5px] uppercase tracking-wide text-muted">{t.custom ? 'Saved by you' : t.categories[0]}</div></div>
      </div>
      <p className="text-[13px] leading-snug text-muted">{t.description}</p>
      <MiniFlow template={t} active={hover || selected} />
      <div className="mt-auto space-y-1 text-[12px] text-muted">
        <div className="truncate">{describeTrigger(t.trigger)}</div>
        <div className="flex flex-wrap items-center gap-1.5">{t.steps.length} step{t.steps.length === 1 ? '' : 's'} · {complexity(t)} setup{usesAi(t) && <Badge tone="accent">Needs AI provider</Badge>}</div>
      </div>
      {error && <p role="alert" className="text-[12px] text-bad">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" className="flex-1" aria-label={`Preview ${t.name}`} onClick={() => nav(`/workflows/template/${t.id}`)} icon={<Eye size={14} />}>Preview</Button>
        <Button size="sm" variant="primary" className="flex-1" aria-label={`Use ${t.name}`} disabled={busy} onClick={() => void use()}>Use template</Button>
        {t.custom && <Button size="sm" variant="ghost" aria-label={`Delete template ${t.name}`} onClick={() => void remove()} icon={<Trash2 size={14} />} />}
      </div>
    </Card>
  )
}

export function Gallery() {
  const saved = useApp((s) => s.settings.savedTemplates) ?? []
  const [query, setQuery] = useState(''); const [sort, setSort] = useState<Sort>('recommended')
  const [category, setCategory] = useState<TemplateCategory | 'All' | 'Mine'>('All')
  const [selected, setSelected] = useState('')
  const all = [...TEMPLATES, ...saved]
  const shown = all.filter((t) => (category === 'All' || (category === 'Mine' ? t.custom : t.categories.includes(category))) && matches(t, query)).sort(SORTS[sort])
  const options: { id: TemplateCategory | 'All' | 'Mine'; label: string; n: number }[] = [
    { id: 'All', label: 'All templates', n: all.length }, ...TEMPLATE_CATEGORIES.map((c) => ({ id: c, label: c, n: all.filter((t) => t.categories.includes(c)).length })), { id: 'Mine', label: 'My saved templates', n: saved.length },
  ]
  return (
    <section aria-labelledby="templates-title">
      <h2 id="templates-title" className="text-[22px] font-semibold tracking-tight">Workflow Templates</h2>
      <p className="mt-0.5 text-[13.5px] text-muted">Start with a ready-made automation and customize it.</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label className="relative min-w-0 flex-1"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input type="search" aria-label="Search templates" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search templates" className={`${inputClass} pl-9`} /></label>
        <select aria-label="Sort templates" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={`${inputClass} sm:w-52`}><option value="recommended">Recommended</option><option value="name">Name</option><option value="short">Fewest steps</option><option value="long">Most steps</option><option value="simple">Easiest setup</option></select>
      </div>
      <div className="mt-4 lg:grid lg:grid-cols-[190px_minmax(0,1fr)] lg:gap-5">
        <nav aria-label="Template categories" className="hide-scrollbar -mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 lg:mx-0 lg:mb-0 lg:flex-col lg:gap-0.5 lg:self-start lg:overflow-visible lg:px-0">
          {options.map((o) => (
            <button key={o.id} type="button" aria-pressed={category === o.id} onClick={() => setCategory(o.id)} className={cx('flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-left text-[13px] transition lg:whitespace-normal', category === o.id ? 'bg-ink font-medium text-bg' : 'text-muted hover:bg-surface-2 hover:text-ink')}>
              {o.label}<span className="text-[11px] tabular-nums opacity-60">{o.n}</span>
            </button>
          ))}
        </nav>
        {shown.length ? <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">{shown.map((t) => <TemplateCard key={t.id} t={t} selected={selected === t.id} onSelect={() => setSelected(t.id)} />)}</div>
          : category === 'Mine' && !saved.length ? <Empty title="No saved templates yet">Open any automation and press “Save as template”.</Empty>
            : <Empty title="No templates match">Try another word or category.</Empty>}
      </div>
    </section>
  )
}
