// Test/tooling helper: runs the REAL Stockfish (lite, single-threaded WASM) as a child
// process speaking UCI over stdio. Each call yields a fully isolated engine.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { UciEngine, type Transport } from '../engine/uci'

export async function createNodeEngine(): Promise<UciEngine> {
  const require = createRequire(import.meta.url)
  const enginePath: string = require('stockfish').findEngine('lite-single')
  const child = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'ignore'] })
  let cb: (l: string) => void = () => {}
  createInterface({ input: child.stdout! }).on('line', (l) => cb(l))
  const t: Transport = {
    send: (c) => { child.stdin!.write(c + '\n') },
    onMessage: (f) => { cb = f },
    terminate: () => { child.stdin!.end(); child.kill() },
  }
  const e = new UciEngine(t)
  await e.init(30000)
  return e
}
