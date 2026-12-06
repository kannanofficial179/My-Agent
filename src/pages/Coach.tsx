import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Bot, Send, Trash2, Lightbulb, Search, ShieldAlert, Compass, Sparkles, GraduationCap, Baby, Brain } from 'lucide-react'
import { Chess } from 'chess.js'
import { Board } from '@/components/Board'
import { Badge, Button, Card, PageHeader, Spinner, cx } from '@/components/ui'
import { addCoachMessage, clearCoach, getAnalysis, getGame, listCoachMessages, listGames } from '@/db/db'
import type { CoachMessage, GameRecord } from '@/db/types'
import { getAnalysisEngine } from '@/engine/browser'
import { analyzeGame, evalLabel, type GameAnalysis } from '@/lib/analysis'
import { CANDIDATE_CHECKLIST, ENDGAME_PRINCIPLES, OPENING_PRINCIPLES, detectIntent, explainMove, hintFor, planFor, threatsAgainst, type Audience, type Intent } from '@/lib/coach'
import { START_FEN, formatLine, hangingPieces, pvToSan, PIECE_NAME } from '@/lib/chessUtils'
import { lineToWhiteCp } from '@/engine/uci'
import { replay } from '@/lib/game'
import { useApp } from '@/store/app'

const CHIPS: { intent: Intent; label: string; icon: typeof Bot }[] = [
  { intent: 'explain', label: 'Explain this move', icon: Search },
  { intent: 'better', label: 'Show a better move', icon: Sparkles },
  { intent: 'hint', label: 'Give me a hint', icon: Lightbulb },
  { intent: 'threats', label: 'What are the threats?', icon: ShieldAlert },
  { intent: 'plan', label: 'What’s my plan?', icon: Compass },
  { intent: 'habits', label: 'My common mistakes', icon: GraduationCap },
]

export default function Coach() {
  const [sp, setSp] = useSearchParams()
  const profile = useApp((s) => s.profile)!
  const [games, setGames] = useState<GameRecord[]>([])
  const [game, setGame] = useState<GameRecord | null>(null)
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null)
  const [ply, setPly] = useState(0)
  const [customFen, setCustomFen] = useState('')
  const [fenError, setFenError] = useState('')
  const [useCustom, setUseCustom] = useState(false)
  const [audience, setAudience] = useState<Audience>('beginner')
  const [msgs, setMsgs] = useState<CoachMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [arrow, setArrow] = useState<{ from: string; to: string } | null>(null)
  const [hintStage, setHintStage] = useState(0)
  const endRef = useRef<HTMLDivElement>(null)
  const gameId = game?.id

  useEffect(() => { void listGames().then(setGames) }, [])
  useEffect(() => {
    const gid = sp.get('game')
    if (gid) { void getGame(gid).then((g) => { if (g) { setGame(g); setPly(Number(sp.get('ply') ?? g.sans.length)); setUseCustom(false) } }) }
  }, [sp])
  useEffect(() => { if (gameId) void getAnalysis(gameId).then((a) => setAnalysis(a ?? null)); else setAnalysis(null) }, [gameId])
  useEffect(() => { void listCoachMessages(gameId).then(setMsgs) }, [gameId])
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [msgs, busy])

  const rep = useMemo(() => (game ? replay(game.startFen, game.sans) : null), [game])
  const fen = useCustom && customFen ? customFen : rep ? rep.fens[Math.min(ply, rep.fens.length - 1)] : START_FEN
  const lastMove = !useCustom && rep && ply > 0 ? { from: rep.moves[ply - 1].from, to: rep.moves[ply - 1].to } : null
  useEffect(() => { setArrow(null); setHintStage(0) }, [fen])

  const say = useCallback(async (role: 'user' | 'coach', text: string) => {
    const m: CoachMessage = { gameId, at: Date.now(), role, text }
    await addCoachMessage(m)
    setMsgs((x) => [...x, m])
  }, [gameId])

  const engineTop = useCallback(async (f: string, multipv = 3) => {
    const e = await getAnalysisEngine()
    e.setOption('UCI_LimitStrength', false); e.setOption('Skill Level', 20)
    return e.search(f, { depth: 14, multipv, timeoutMs: 25000 })
  }, [])

  const answer = useCallback(async (intent: Intent, aud: Audience = audience): Promise<string> => {
    const c = new Chess(fen)
    const turn = c.turn()
    if (c.isGameOver()) return 'The game is over in this position. Step back a move to analyse the critical moment.'
    switch (intent) {
      case 'explain': {
        if (useCustom || !rep || ply === 0) return 'Select a saved game and a move first (use the arrows below the board), then ask me to explain it. For a loose position I can show better moves, threats and plans.'
        let m = analysis?.moves[ply - 1]
        if (!m) {
          const a = await analyzeGame(await getAnalysisEngine(), [rep.moves[ply - 1].san], { startFen: rep.fens[ply - 1], depth: 12 })
          m = a.moves[0]
        }
        const x = explainMove(m, aud)
        if (x.arrow) setArrow(x.arrow)
        return [x.paragraphs.join('\n\n'), x.tips[0] ? `**Lesson:** ${x.tips[0]}` : ''].filter(Boolean).join('\n\n')
      }
      case 'better': {
        const r = await engineTop(fen, 3)
        const white = turn === 'w'
        const lines = r.lines.map((l, i) => {
          const san = pvToSan(fen, l.pv, 5)
          const cp = lineToWhiteCp(l, white)
          return `${i + 1}. **${san[0]}**  (${evalLabel(cp)})  ${formatLine(fen, san)}`
        })
        if (r.bestmove) setArrow({ from: r.bestmove.slice(0, 2), to: r.bestmove.slice(2, 4) })
        return `Stockfish’s top candidates for ${turn === 'w' ? 'White' : 'Black'} (depth 14):\n\n${lines.join('\n')}\n\nEvaluations are from White’s point of view.`
      }
      case 'hint': {
        const r = await engineTop(fen, 1)
        if (!r.bestmove) return 'I could not find a move here.'
        const stage = Math.min(3, hintStage + 1) as 1 | 2 | 3
        setHintStage(stage)
        if (stage >= 2) setArrow({ from: r.bestmove.slice(0, 2), to: r.bestmove.slice(0, 2) })
        if (stage === 3) setArrow({ from: r.bestmove.slice(0, 2), to: r.bestmove.slice(2, 4) })
        return hintFor(fen, r.bestmove, stage) + (stage < 3 ? '  (Ask again for a stronger hint.)' : '')
      }
      case 'threats': {
        const t = threatsAgainst(fen)
        const mine = hangingPieces(fen, turn).map((h) => `${PIECE_NAME[h.type]} on ${h.square}`)
        const theirs = hangingPieces(fen, turn === 'w' ? 'b' : 'w').map((h) => `${PIECE_NAME[h.type]} on ${h.square}`)
        const parts: string[] = []
        if (c.isCheck()) parts.push('You are in check — you must deal with it first: capture the checking piece, block, or move the king.')
        parts.push(t.length ? `If it were your opponent’s turn, they would threaten:\n${t.map((x) => `• ${x.detail}`).join('\n')}` : 'I do not see any immediate forcing threat from your opponent (no mate, no free captures).')
        if (mine.length) parts.push(`Your loose pieces: ${mine.join(', ')}.`)
        if (theirs.length) parts.push(`Your opponent’s loose pieces: ${theirs.join(', ')} — maybe you can win one.`)
        parts.push(`Checklist: ${CANDIDATE_CHECKLIST[1]}`)
        return parts.join('\n\n')
      }
      case 'plan': {
        const plan = planFor(fen, turn, aud)
        return `Strategic ideas for ${turn === 'w' ? 'White' : 'Black'}:\n${plan.map((p) => `• ${p}`).join('\n')}\n\nThese come from concrete features of the position (structure, development, king safety, files). Combine them with tactics: check forcing moves first.`
      }
      case 'beginner': setAudience('beginner'); return 'Got it — I’ll explain in simple language from now on. Ask me about a move again.'
      case 'advanced': setAudience('advanced'); return 'Understood — I’ll include evaluations, win-probability loss and main lines. Ask me about a move again.'
      case 'opening': return `Opening principles:\n${OPENING_PRINCIPLES.map((p) => `• ${p}`).join('\n')}\n\nVisit the Openings page to practise real lines.`
      case 'endgame': return `Endgame principles:\n${ENDGAME_PRINCIPLES.map((p) => `• ${p}`).join('\n')}`
      case 'habits': {
        const all = await listGames()
        const analysed = (await Promise.all(all.filter((g) => g.analysis).map(async (g) => ({ g, a: await getAnalysis(g.id) })))).filter((x) => x.a)
        if (!analysed.length) return 'I have no analysed games yet. Play a game, press “Analyse game”, and I will find recurring patterns in your play.'
        let blunders = 0, missedMates = 0, missedWins = 0, moves = 0
        const phase = { opening: 0, middlegame: 0, endgame: 0 }
        for (const { g, a } of analysed) {
          const side = g.playerColor ?? 'w'
          for (const m of a!.moves.filter((x) => x.color === side)) {
            moves++
            if (m.quality === 'blunder' || m.quality === 'mistake') { blunders++; phase[m.phase]++ }
            if (m.missedMate) missedMates++
            if (m.missedWin) missedWins++
          }
        }
        const worst = (Object.entries(phase).sort((x, y) => y[1] - x[1])[0])
        return `Across ${analysed.length} analysed game(s) and ${moves} of your moves:\n• Mistakes and blunders: ${blunders} (${Math.round((blunders / Math.max(1, moves)) * 100)}% of moves)\n• Most of them came in the **${worst[0]}** (${worst[1]}).\n• Missed forced mates: ${missedMates} · missed wins: ${missedWins}.\n\nSuggestion: ${worst[0] === 'opening' ? 'review opening principles and one repertoire' : worst[0] === 'endgame' ? 'study essential endgames' : 'do daily tactical puzzles and the blunder-check routine'}.`
      }
      default:
        return 'I can: **explain a move**, **show better moves**, **give a hint**, **list the threats**, **suggest a plan**, explain things in beginner or advanced language, and review your **common mistakes**. Pick a quick action or ask in your own words, e.g. “why was my move bad?”'
    }
  }, [fen, audience, ply, rep, analysis, useCustom, engineTop, hintStage])

  const ask = useCallback(async (intent: Intent, userText: string) => {
    if (busy) return
    setBusy(true)
    await say('user', userText)
    try { await say('coach', await answer(intent)) }
    catch { await say('coach', 'The engine did not respond. Try again in a moment — the coach never guesses without engine data.') }
    setBusy(false)
  }, [busy, answer, say])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const t = input.trim()
    if (!t) return
    setInput('')
    void ask(detectIntent(t), t)
  }

  const applyFen = () => {
    try { new Chess(customFen); setFenError(''); setUseCustom(true) } catch { setFenError('That is not a valid FEN.') }
  }

  const render = (t: string) => t.split('\n').map((line, i) => <p key={i} className={cx(!line && 'h-2')}>{line.split(/(\*\*[^*]+\*\*)/g).map((s, j) => (s.startsWith('**') ? <b key={j}>{s.slice(2, -2)}</b> : s))}</p>)

  return (
    <div>
      <PageHeader title="AI Coach" subtitle="An offline coach: Stockfish supplies the facts, a rules-based engine turns them into explanations. No internet, no guessing."
        actions={<><Badge tone="good">Runs offline</Badge><Badge tone="muted">{audience === 'beginner' ? <><Baby size={12} />Simple</> : <><Brain size={12} />Advanced</>}</Badge></>} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,560px)_1fr]">
        <div className="board-fit mx-auto w-full space-y-3">
          <Board fen={fen} lastMove={lastMove} arrows={arrow && arrow.from !== arrow.to ? [{ ...arrow, color: 'rgba(74,222,128,.9)' }] : undefined} highlights={arrow && arrow.from === arrow.to ? { [arrow.from]: 'rgba(74,222,128,.55)' } : undefined} label="Coach board" />
          <Card className="space-y-3">
            <label className="block text-xs text-muted">Position from a saved game
              <select value={useCustom ? '' : gameId ?? ''} onChange={(e) => { const id = e.target.value; setUseCustom(false); if (!id) { setGame(null); setSp({}) } else setSp({ game: id }) }} className="mt-1 h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm text-ink" aria-label="Choose game">
                <option value="">— none (start position) —</option>
                {games.map((g) => <option key={g.id} value={g.id}>{g.white.name} vs {g.black.name} · {new Date(g.updatedAt).toLocaleDateString()}</option>)}
              </select>
            </label>
            {game && !useCustom && <div className="flex items-center gap-2 text-sm"><input type="range" min={0} max={game.sans.length} value={ply} onChange={(e) => setPly(Number(e.target.value))} className="flex-1 accent-[var(--accent)]" aria-label="Move number" /><span className="w-24 text-right tabular-nums text-muted">{ply === 0 ? 'start' : `ply ${ply}: ${game.sans[ply - 1]}`}</span></div>}
            <div className="flex gap-2"><input value={customFen} onChange={(e) => setCustomFen(e.target.value)} placeholder="…or paste a FEN" aria-label="FEN" className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 font-mono text-xs outline-none focus:border-accent" /><Button onClick={applyFen} disabled={!customFen.trim()}>Use</Button></div>
            {fenError && <div className="text-xs text-bad">{fenError}</div>}
          </Card>
        </div>

        <Card className="flex min-h-[560px] flex-col p-0">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div className="flex items-center gap-2 font-medium"><Bot size={18} className="text-accent" />Coach</div>
            <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={async () => { await clearCoach(gameId); setMsgs([]) }}>Clear</Button>
          </div>
          <div className="flex-1 space-y-3 overflow-auto p-4" aria-live="polite">
            {msgs.length === 0 && (
              <div className="rounded-2xl bg-surface-2 p-4 text-sm leading-relaxed">
                <div className="mb-1 font-medium">Hi {profile.name}!</div>
                Pick a position, then ask me anything: <i>“Why was my move bad?”</i>, <i>“Show a better move”</i>, <i>“What are the threats?”</i> Every answer is based on Stockfish’s real evaluation of the position — I only explain what the engine verified.
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={cx('max-w-[92%] space-y-1.5 rounded-2xl px-4 py-3 text-sm leading-relaxed', m.role === 'user' ? 'ml-auto bg-accent text-white' : 'bg-surface-2')}>{render(m.text)}</div>
            ))}
            {busy && <div className="rounded-2xl bg-surface-2 px-4 py-3"><Spinner label="Consulting Stockfish…" /></div>}
            <div ref={endRef} />
          </div>
          <div className="space-y-3 border-t border-line p-4">
            <div className="flex flex-wrap gap-1.5">
              {CHIPS.map(({ intent, label, icon: Icon }) => <button key={intent} disabled={busy} onClick={() => ask(intent, label)} className="flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs text-muted transition hover:bg-surface-3 hover:text-ink disabled:opacity-50"><Icon size={13} />{label}</button>)}
              <button disabled={busy} onClick={() => ask('beginner', 'Explain in beginner language')} className="rounded-full bg-surface-2 px-3 py-1.5 text-xs text-muted hover:bg-surface-3 hover:text-ink">Beginner language</button>
              <button disabled={busy} onClick={() => ask('advanced', 'Give me an advanced explanation')} className="rounded-full bg-surface-2 px-3 py-1.5 text-xs text-muted hover:bg-surface-3 hover:text-ink">Advanced explanation</button>
            </div>
            <form onSubmit={submit} className="flex gap-2"><input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about this position…" aria-label="Ask the coach" className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-4 text-sm outline-none focus:border-accent" /><Button type="submit" variant="primary" disabled={busy || !input.trim()} icon={<Send size={16} />} aria-label="Send" /></form>
            <p className="text-[11px] text-muted">Offline rules-based coach. A local language model is not bundled; none is required.</p>
          </div>
        </Card>
      </div>
    </div>
  )
}
