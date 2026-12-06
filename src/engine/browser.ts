import { UciEngine, type Transport } from './uci'

const ENGINE_URL = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`

export function workerTransport(): Transport {
  const w = new Worker(ENGINE_URL)
  return {
    send: (c) => w.postMessage(c),
    onMessage: (cb) => { w.onmessage = (e) => cb(String(e.data)) },
    terminate: () => w.terminate(),
  }
}

async function make(): Promise<UciEngine> {
  const e = new UciEngine(workerTransport())
  await e.init()
  e.setOption('Hash', 32)
  return e
}

let play: Promise<UciEngine> | null = null
let analysis: Promise<UciEngine> | null = null

/** Engine used for the AI opponent (strength is reconfigured per move). */
export function getPlayEngine(): Promise<UciEngine> {
  return (play ??= make().catch((e) => { play = null; throw e }))
}
/** Separate engine for hints, analysis, puzzles and training so it never disturbs a game. */
export function getAnalysisEngine(): Promise<UciEngine> {
  return (analysis ??= make().catch((e) => { analysis = null; throw e }))
}
export async function resetEngine(kind: 'play' | 'analysis') {
  const p = kind === 'play' ? play : analysis
  if (kind === 'play') play = null; else analysis = null
  try { (await p)?.terminate() } catch { /* ignore */ }
}
