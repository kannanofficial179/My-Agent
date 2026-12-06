import type { Quality } from '@/lib/analysis'

export const QUALITY: Record<Quality, { label: string; sym: string; color: string }> = {
  best: { label: 'Best', sym: '★', color: '#a98a52' },
  excellent: { label: 'Excellent', sym: '!', color: '#5b8667' },
  good: { label: 'Good', sym: '✓', color: '#8fb59a' },
  inaccuracy: { label: 'Inaccuracy', sym: '?!', color: '#c9a24a' },
  mistake: { label: 'Mistake', sym: '?', color: '#c9824a' },
  blunder: { label: 'Blunder', sym: '??', color: '#c0524a' },
}
export const QUALITY_ORDER: Quality[] = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder']

export function QualityDot({ q }: { q: Quality }) {
  const m = QUALITY[q]
  return <span className="inline-grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold text-white" style={{ background: m.color }} title={m.label}>{m.sym}</span>
}
