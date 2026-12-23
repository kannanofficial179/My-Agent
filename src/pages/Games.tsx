import { useEffect, useMemo, useRef, useState } from 'react'

import { fromGame } from '@/share/serialize'
import { ShareIcon } from '@/share/ui/ShareButton'
import { useNavigate } from 'react-router-dom'
import { Search, Upload, Download, Trash2, Microscope, Play, History as HistoryIcon, FileText, Cpu, Users, Eye } from 'lucide-react'
import { Badge, Button, Card, Empty, Modal, PageHeader, Segmented } from '@/components/ui'
import { deleteGame, listGames, putGame } from '@/db/db'
import type { GameRecord } from '@/db/types'
import { downloadText, exportAllPgn } from '@/db/backup'
import { importPgn } from '@/lib/pgn'
import { reasonText } from '@/lib/chessUtils'
import { useApp } from '@/store/app'

function outcome(g: GameRecord): 'win' | 'loss' | 'draw' | 'live' | 'neutral' {
  if (g.status === 'active') return 'live'
  if (g.result === '1/2-1/2') return 'draw'
  if (g.mode !== 'ai' || !g.playerColor) return 'neutral'
  return (g.result === '1-0') === (g.playerColor === 'w') ? 'win' : 'loss'
}

export default function Games() {
  const nav = useNavigate()
  const notify = useApp((s) => s.notify)
  const [games, setGames] = useState<GameRecord[] | null>(null)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'win' | 'loss' | 'draw' | 'live'>('all')
  const [mode, setMode] = useState<'all' | 'ai' | 'local'>('all')
  const [del, setDel] = useState<GameRecord | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [text, setText] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const file = useRef<HTMLInputElement>(null)

  const load = () => listGames().then(setGames)
  useEffect(() => { void load() }, [])

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (games ?? []).filter((g) => {
      if (mode !== 'all' && g.mode !== mode) return false
      const o = outcome(g)
      if (filter !== 'all' && o !== filter) return false
      if (term && !`${g.white.name} ${g.black.name} ${g.pgn} ${g.result}`.toLowerCase().includes(term)) return false
      return true
    })
  }, [games, q, filter, mode])

  const doImport = async (src: string) => {
    const out = importPgn(src)
    for (const g of out.games) await putGame(g)
    setErrors(out.errors)
    if (out.games.length) { notify({ title: `Imported ${out.games.length} game${out.games.length > 1 ? 's' : ''}`, kind: 'success' }); setText(''); if (!out.errors.length) setImportOpen(false); await load() }
    else if (!out.errors.length) setErrors(['No games found in that text.'])
  }

  return (
    <div>
      <PageHeader title="Games & Analysis"
        actions={<>
          <Button onClick={() => setImportOpen(true)} icon={<Upload size={16} />}>Import PGN</Button>
          <Button disabled={!games?.length} onClick={async () => downloadText('hobbay-games.pgn', await exportAllPgn(), 'application/x-chess-pgn')} icon={<Download size={16} />}>Export all PGN</Button>
        </>} />
      <Card className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-52 flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players, moves, results…" aria-label="Search games" className="h-10 w-full rounded-xl border border-line bg-surface-2 pl-9 pr-3 text-sm outline-none focus:border-accent" /></div>
        <Segmented value={filter} onChange={setFilter} label="Result filter" options={[{ value: 'all', label: 'All' }, { value: 'win', label: 'Wins' }, { value: 'loss', label: 'Losses' }, { value: 'draw', label: 'Draws' }, { value: 'live', label: 'Unfinished' }]} />
        <Segmented value={mode} onChange={setMode} label="Mode filter" options={[{ value: 'all', label: 'Any' }, { value: 'ai', label: 'vs AI' }, { value: 'local', label: 'Local' }]} />
      </Card>

      {games === null ? null : games.length === 0 ? (
        <Empty icon={<HistoryIcon size={28} />} title="No games yet">Finish a game against the AI or import a PGN and it will appear here. Everything is stored locally.<div className="mt-3"><Button variant="primary" onClick={() => nav('/play')}>Play a game</Button></div></Empty>
      ) : rows.length === 0 ? <Empty title="No games match those filters" /> : (
        <div className="space-y-2">
          {rows.map((g) => {
            const o = outcome(g)
            const opp = g.mode === 'ai' ? (g.playerColor === 'w' ? g.black : g.white) : null
            return (
              <Card key={g.id} data-share-host className="flex flex-wrap items-center gap-4 p-4">
                <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xs font-bold ${o === 'win' ? 'bg-good/15 text-good' : o === 'loss' ? 'bg-bad/15 text-bad' : o === 'draw' ? 'bg-warn/15 text-warn' : 'bg-surface-3 text-muted'}`}>
                  {o === 'win' ? 'WIN' : o === 'loss' ? 'LOSS' : o === 'draw' ? 'DRAW' : o === 'live' ? 'LIVE' : g.result}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-medium">{g.white.name.replace(/^Stockfish/, 'Intelligence')} <span className="text-muted">vs</span> {g.black.name.replace(/^Stockfish/, 'Intelligence')}
                    {g.mode === 'ai' ? <Badge><Cpu size={11} />AI</Badge> : <Badge><Users size={11} />Local</Badge>}
                    {g.analysis && <Badge tone="accent"><Microscope size={11} />Analysed</Badge>}
                    {opp?.levelId && <Badge>Level {opp.levelId}</Badge>}
                  </div>
                  <div className="text-xs text-muted">{new Date(g.updatedAt).toLocaleString([], { hour12: true })} · {g.sans.length} plies · {g.status === 'finished' ? reasonText(g.reason, g.result) : 'In progress'}{g.ratingDelta !== undefined && ` · rating ${g.ratingDelta >= 0 ? '+' : ''}${g.ratingDelta}`}</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {g.status === 'active' ? <Button size="sm" variant="gold" icon={<Play size={14} />} onClick={() => nav(g.mode === 'ai' ? '/play' : '/versus')}>Continue</Button> : null}
                  <Button size="sm" variant="primary" icon={g.analysis ? <Eye size={14} /> : <Microscope size={14} />} onClick={() => nav(`/analysis/${g.id}${g.analysis ? '' : '?run=1'}`)}>{g.analysis ? 'Review' : 'Analyse'}</Button>
                  <Button size="sm" variant="ghost" aria-label="Export PGN" icon={<FileText size={14} />} onClick={() => downloadText(`game-${g.id.slice(0, 8)}.pgn`, g.pgn, 'application/x-chess-pgn')} />
                  <ShareIcon build={() => fromGame(g)} label="Share game" />
                  <Button size="sm" variant="ghost" aria-label="Delete game" icon={<Trash2 size={14} />} onClick={() => setDel(g)} />
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <Modal open={!!del} onClose={() => setDel(null)} title="Delete this game?">
        <p className="text-sm text-muted">{del && del.white.name.replace(/^Stockfish/, 'Intelligence')} vs {del && del.black.name.replace(/^Stockfish/, 'Intelligence')}, with its analysis and coach conversation, will be removed from this device. This cannot be undone — export the PGN first if you want a copy.</p>
        <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setDel(null)}>Cancel</Button><Button variant="danger" onClick={async () => { if (del) await deleteGame(del.id); setDel(null); await load() }}>Delete</Button></div>
      </Modal>
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import PGN" wide>
        <p className="mb-3 text-sm text-muted">Paste one or several games, or choose a .pgn file. Files are read locally and never uploaded.</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder='[Event "…"]  1. e4 e5 2. Nf3 …' className="w-full rounded-xl border border-line bg-surface-2 p-3 font-mono text-xs outline-none focus:border-accent" aria-label="PGN text" />
        {errors.length > 0 && <ul className="mt-2 space-y-1 text-sm text-bad">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
        <div className="mt-4 flex flex-wrap justify-between gap-2">
          <input ref={file} type="file" accept=".pgn,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) await doImport(await f.text()); e.target.value = '' }} />
          <Button onClick={() => file.current?.click()} icon={<Upload size={15} />}>Choose file…</Button>
          <div className="flex gap-2"><Button onClick={() => setImportOpen(false)}>Close</Button><Button variant="primary" disabled={!text.trim()} onClick={() => doImport(text)}>Import</Button></div>
        </div>
      </Modal>
    </div>
  )
}
