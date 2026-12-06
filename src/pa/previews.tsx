import type { ReactNode } from 'react'
import { cx } from '@/components/ui'

type Any = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const Grid = ({ cols, children, className }: { cols: number; children: ReactNode; className?: string }) => <div className={cx('grid gap-0.5 rounded-xl bg-line p-0.5', className)} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{children}</div>

/** A tiny, read-only picture of a game's saved state (so the dashboard can show where you left off). */
export function previewFor({ id, state }: { id: string; state: unknown }): { node: ReactNode; line: string } | null {
  const s = state as Any | null
  if (!s) return null
  try {
    switch (id) {
      case 'sudoku': return { line: `${s.n}×${s.n} · ${s.level} · ${s.grid.filter(Boolean).length}/${s.grid.length} filled`, node: <Grid cols={s.n}>{s.grid.map((v: number, i: number) => <div key={i} className={cx('grid aspect-square place-items-center bg-surface text-[9px] font-medium', s.puzzle[i] ? 'text-ink' : 'text-accent')}>{v || ''}</div>)}</Grid> }
      case '2048': { const g: number[][] = Array.from({ length: 4 }, () => new Array(4).fill(0)); for (const t of s.g.tiles) g[t.r][t.c] = t.v; return { line: `Score ${s.g.score.toLocaleString()}`, node: <Grid cols={4}>{g.flat().map((v, i) => <div key={i} className={cx('grid aspect-square place-items-center bg-surface text-[10px] font-semibold', v ? 'text-accent' : 'text-transparent')}>{v || '·'}</div>)}</Grid> } }
      case 'lights-out': return { line: `${s.n}×${s.n} · ${s.moves} moves`, node: <Grid cols={s.n}>{s.cells.map((on: boolean, i: number) => <div key={i} className={cx('aspect-square', on ? 'bg-[#e9d59f]' : 'bg-surface-3')} />)}</Grid> }
      case 'sliding': return { line: `${s.n}×${s.n} · ${s.moves} moves`, node: <Grid cols={s.n}>{s.tiles.map((v: number, i: number) => <div key={i} className={cx('grid aspect-square place-items-center text-[10px] font-medium', v ? 'bg-surface-2' : 'bg-transparent')}>{v || ''}</div>)}</Grid> }
      case 'nonogram': return { line: `${s.n}×${s.n} · ${s.marks.filter((m: number) => m === 1).length} filled`, node: <Grid cols={s.n}>{s.marks.map((m: number, i: number) => <div key={i} className={cx('aspect-square', m === 1 ? 'bg-ink' : 'bg-surface')} />)}</Grid> }
      case 'memory-match': return { line: `${s.g.matches}/${s.g.cards.length / 2} pairs · ${s.g.moves} moves`, node: <Grid cols={s.g.cards.length > 16 ? 6 : 4}>{s.g.matched.map((m: boolean, i: number) => <div key={i} className={cx('aspect-square rounded-[3px]', m ? 'bg-good/50' : 'bg-ink/80')} />)}</Grid> }
      case 'minesweeper': return { line: `${s.level} · ${s.board.revealed} cells opened`, node: <Grid cols={s.board.w > 16 ? 15 : s.board.w}>{s.board.state.slice(0, s.board.w > 16 ? 15 * 16 : s.board.state.length).map((v: number, i: number) => <div key={i} className={cx('aspect-square', v === 1 ? 'bg-bg' : v === 2 ? 'bg-accent/60' : 'bg-surface-3')} />)}</Grid> }
      case 'hanoi': return { line: `${s.disks} disks · ${s.moves} moves`, node: <div className="flex h-full items-end justify-around gap-1 rounded-xl bg-surface-2 p-2">{s.st.rods.map((rod: number[], r: number) => <div key={r} className="flex flex-col-reverse items-center gap-px">{rod.map((d) => <div key={d} className="h-1.5 rounded-full bg-accent" style={{ width: 8 + (d / s.disks) * 28 }} />)}</div>)}</div> }
      case 'sequence': case 'spatial': return { line: `Question ${Math.min(s.idx + 1, s.qs.length)}/${s.qs.length} · ${s.picks.filter((p: number | null, i: number) => p !== null && p === s.qs[i].answer).length} correct`, node: null }
      case 'river': return { line: `${s.history.length} crossings so far`, node: null }
      default: return null
    }
  } catch { return null }
}
