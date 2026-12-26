/** Draws Markdown as React elements. Nothing is ever inserted as HTML, so text from a file or a provider can't carry code. */
import { lazy, memo, Suspense, useEffect, useMemo, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { parseInline, parseMarkdown, type MdBlock } from '@/lib/markdown'
import { cx } from '@/components/ui'
import { fromMermaid } from '@/visual/diagram'

const DiagramView = lazy(() => import('@/visual/ui/DiagramView').then((m) => ({ default: m.DiagramView })))
/** A diagram an AI provider wrote as text is drawn, if every line of it is understood. Otherwise the text stays. */
function Drawn({ text, or }: { text: string; or: React.ReactNode }) { const d = useMemo(() => fromMermaid(text), [text]); return d ? <Suspense fallback={or}><div className="rounded-xl border border-line bg-surface p-3"><DiagramView d={d} title="Diagram" /></div></Suspense> : or }

export function CopyButton({ text, label = 'Copy', className }: { text: string | (() => string); label?: string; className?: string }) {
  const [state, setState] = useState<'' | 'done' | 'no'>('')
  useEffect(() => { if (!state) return; const t = setTimeout(() => setState(''), 1600); return () => clearTimeout(t) }, [state])
  return <button type="button" aria-label={state === 'done' ? 'Copied' : state === 'no' ? 'Copying is blocked by the browser' : label} title={label} onClick={() => { void navigator.clipboard.writeText(typeof text === 'string' ? text : text()).then(() => setState('done'), () => setState('no')) }} className={className ?? 'grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink'}>{state === 'done' ? <Check size={14} /> : <Copy size={14} />}</button>
}
/** A formula as MathML, which browsers draw and screen readers read. Until it is ready, or if it isn't valid, the source is shown. */
function Maths({ tex, block }: { tex: string; block?: boolean }) {
  const [node, setNode] = useState<string | null>(null)
  useEffect(() => { let on = true; void import('katex').then((k) => { if (on) try { setNode(k.default.renderToString(tex, { output: 'mathml', displayMode: block, throwOnError: true, trust: false, strict: 'ignore' })) } catch { setNode(null) } }).catch(() => {}); return () => { on = false } }, [tex, block])
  if (node === null) return <code className="rounded bg-surface-2 px-1 font-mono text-[.92em]">{tex}</code>
  // the only markup placed as is: made by KaTeX from the formula, with its link and HTML commands off
  return <span className={block ? 'block overflow-x-auto py-1 text-center' : undefined} dangerouslySetInnerHTML={{ __html: node }} />
}
export function Inline({ text }: { text: string }) {
  return <>{parseInline(text).map((x, i) => {
    switch (x.t) {
      case 'br': return <br key={i} />
      case 'bold': return <strong key={i} className="font-semibold">{x.v}</strong>
      case 'italic': return <em key={i}>{x.v}</em>
      case 'strike': return <del key={i}>{x.v}</del>
      case 'code': return <code key={i} className="rounded bg-surface-3/70 px-1 py-px font-mono text-[.9em]">{x.v}</code>
      case 'math': return <Maths key={i} tex={x.v} />
      case 'link': return <a key={i} href={x.href} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">{x.v}</a>
      default: return x.v
    }
  })}</>
}
function List({ b }: { b: Extract<MdBlock, { t: 'list' }> }) {
  const count = [b.start - 1, 0, 0, 0]
  return <ul role="list" className="space-y-1">{b.items.map((it, i) => { count[it.depth]++; count.fill(0, it.depth + 1); return <li key={i} className="flex gap-2" style={{ paddingLeft: it.depth * 18 }}><span aria-hidden={!b.ordered} className="min-w-[1.1em] shrink-0 text-right tabular-nums text-accent">{b.ordered ? `${count[it.depth]}.` : '•'}</span><span className="min-w-0 flex-1"><Inline text={it.text} /></span></li> })}</ul>
}
function Block({ b }: { b: MdBlock }) {
  switch (b.t) {
    case 'heading': { const H = (['h2', 'h3', 'h4', 'h5', 'h6', 'h6'] as const)[b.level - 1]; return <H className={cx('font-semibold', b.level === 1 ? 'text-[1.3em]' : b.level === 2 ? 'pt-1 text-[1.14em]' : 'text-[1.02em]')}><Inline text={b.text} /></H> }
    case 'para': return <p><Inline text={b.text} /></p>
    case 'quote': return <blockquote className="border-l-[3px] border-[#c9a96a]/60 pl-3 text-ink/80"><Inline text={b.text} /></blockquote>
    case 'math': return <Maths tex={b.text} block />
    case 'hr': return <hr className="border-line" />
    case 'list': return <List b={b} />
    case 'code': { const code = <div className="overflow-hidden rounded-xl border border-line bg-bg"><div className="flex h-9 items-center justify-between border-b border-line pl-3 pr-1 text-[11.5px] text-muted"><span>{b.lang || 'Code'}</span><CopyButton text={b.text} label="Copy code" /></div><pre tabIndex={0} className="overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed"><code>{b.text}</code></pre></div>; return b.lang === 'mermaid' ? <Drawn text={b.text} or={code} /> : code }
    case 'table': return <div tabIndex={0} role="group" aria-label="Table" className="overflow-x-auto rounded-xl border border-line"><table className="w-full border-collapse text-[.93em]"><thead className="bg-surface-2"><tr>{b.head.map((c, i) => <th key={i} className={cx('whitespace-nowrap px-3 py-2 font-semibold', b.right[i] ? 'text-right' : 'text-left')}><Inline text={c} /></th>)}</tr></thead><tbody>{b.rows.map((r, j) => <tr key={j} className="border-t border-line">{r.map((c, i) => <td key={i} className={cx('min-w-[72px] px-3 py-1.5 align-top', b.right[i] && 'text-right tabular-nums')}><Inline text={c} /></td>)}</tr>)}</tbody></table></div>
  }
}
export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text])
  return <div className={cx('space-y-2.5 break-words', className)}>{blocks.map((b, i) => <Block key={i} b={b} />)}</div>
})
