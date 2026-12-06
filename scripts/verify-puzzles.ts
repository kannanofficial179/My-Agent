/**
 * Independent deep re-verification of src/data/puzzles.json.
 *   npx tsx scripts/verify-puzzles.ts <shard> <shards>     → writes scripts/raw/verify-<shard>.txt (failed ids)
 *   npx tsx scripts/verify-puzzles.ts apply                → removes failed puzzles from puzzles.json
 */
import { Chess } from 'chess.js'
import { readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs'
import { createNodeEngine } from '../src/test/nodeEngine'
import { lineToWhiteCp } from '../src/engine/uci'
import { applyUci } from '../src/lib/chessUtils'

interface P { id: string; fen: string; solution: string[]; goal: 'mate' | 'material' | 'defense'; mateIn?: number; themes: string[] }
const puzzles: P[] = JSON.parse(readFileSync('src/data/puzzles.json', 'utf8'))

if (process.argv[2] === 'apply') {
  const failed = new Set<string>()
  for (const f of readdirSync('scripts/raw').filter((f) => f.startsWith('verify-'))) {
    for (const l of readFileSync(`scripts/raw/${f}`, 'utf8').split('\n')) if (l.trim()) failed.add(l.split(' ')[0])
  }
  const kept = puzzles.filter((p) => !failed.has(p.id))
  writeFileSync('src/data/puzzles.json', JSON.stringify(kept))
  for (const f of readdirSync('scripts/raw').filter((f) => f.startsWith('verify-'))) unlinkSync(`scripts/raw/${f}`)
  console.log(`removed ${failed.size}, kept ${kept.length}`)
  process.exit(0)
}

const shard = Number(process.argv[2]), shards = Number(process.argv[3])
const e = await createNodeEngine()
const failed: string[] = []

const stm = (fen: string, cp: number) => (fen.split(' ')[1] === 'w' ? cp : -cp)

for (const [idx, p] of puzzles.entries()) {
  if (idx % shards !== shard) continue
  const c = new Chess(p.fen)
  let why = ''
  for (let i = 0; i < p.solution.length && !why; i++) {
    const fen = c.fen()
    if (i % 2 === 0) {
      const r = await e.search(fen, { depth: 18, multipv: 2, timeoutMs: 90000 })
      const exp = p.solution[i]
      const l0 = r.lines[0], l1 = r.lines[1]
      const s0 = l0 ? stm(fen, lineToWhiteCp(l0, fen.split(' ')[1] === 'w')) : 0
      if (r.bestmove !== exp) {
        // Accept an equally good alternative (same mate length / within 25cp)
        const alt = r.lines.find((l) => l.pv[0] === exp)
        const sAlt = alt ? stm(fen, lineToWhiteCp(alt, fen.split(' ')[1] === 'w')) : -99999
        const sameMate = alt && l0.mate !== undefined && alt.mate === l0.mate
        if (!(sameMate || sAlt >= s0 - 25)) why = `step ${i}: engine prefers ${r.bestmove} over ${exp}`
      }
      if (!why && i === 0 && p.goal !== 'mate' && l1) {
        const s1 = stm(fen, lineToWhiteCp(l1, fen.split(' ')[1] === 'w'))
        const solverWins = p.goal === 'material'
        if (solverWins && s0 - s1 < 120 && l1.pv[0] !== exp) why = `first move not unique (gap ${s0 - s1})`
      }
      if (!why && p.goal === 'mate' && i === 0 && l0.mate !== p.mateIn) why = `mate length ${l0.mate} ≠ ${p.mateIn}`
    }
    if (!why && !applyUci(c, p.solution[i])) why = `illegal move ${p.solution[i]}`
  }
  if (!why && p.goal === 'mate' && !c.isCheckmate()) why = 'line does not end in checkmate'
  if (!why && p.goal === 'material') {
    const r = await e.search(c.fen(), { depth: 16 })
    const sc = r.lines[0] ? stm(c.fen(), lineToWhiteCp(r.lines[0], c.fen().split(' ')[1] === 'w')) : 0
    const solverIsStm = c.turn() === p.fen.split(' ')[1]
    const solverScore = solverIsStm ? sc : -sc
    if (solverScore < 150) why = `final eval only ${solverScore}`
  }
  if (why) { failed.push(`${p.id} ${why}`); console.log('FAIL', p.id, why) }
}
writeFileSync(`scripts/raw/verify-${shard}.txt`, failed.join('\n'))
console.log(`shard ${shard}: ${failed.length} failed`)
e.terminate(); process.exit(0)
