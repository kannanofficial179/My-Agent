/**
 * Minimal, dependency-free UCI client. It talks to any transport (a Web Worker in
 * the browser, the stockfish npm module in Node tests). Searches are serialised:
 * requesting a new search stops the running one first.
 */
export interface Transport {
  send(cmd: string): void
  onMessage(cb: (line: string) => void): void
  terminate(): void
}

/** Score is from the side-to-move's point of view, exactly as UCI reports it. */
export interface InfoLine {
  multipv: number
  depth: number
  cp?: number
  mate?: number
  pv: string[]
}

export interface SearchResult {
  bestmove: string | null
  lines: InfoLine[]
}

export interface SearchOptions {
  depth?: number
  movetime?: number
  nodes?: number
  multipv?: number
  /** Extra hard timeout in ms. Defaults to movetime + 15s (or 30s for depth searches). */
  timeoutMs?: number
  onInfo?: (lines: InfoLine[]) => void
}

export class EngineTimeoutError extends Error {
  constructor() {
    super('Engine did not answer in time')
    this.name = 'EngineTimeoutError'
  }
}

export interface OptionSpec { min?: number; max?: number }

export function parseInfo(line: string): InfoLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) return null
  if (/\b(lowerbound|upperbound)\b/.test(line)) return null
  const t = line.split(/\s+/)
  const get = (k: string) => {
    const i = t.indexOf(k)
    return i >= 0 ? t[i + 1] : undefined
  }
  const depth = Number(get('depth'))
  const multipv = Number(get('multipv') ?? 1)
  const si = t.indexOf('score')
  const kind = t[si + 1]
  const val = Number(t[si + 2])
  const pvi = t.indexOf('pv')
  if (!Number.isFinite(depth) || !Number.isFinite(val) || pvi < 0) return null
  return {
    multipv,
    depth,
    cp: kind === 'cp' ? val : undefined,
    mate: kind === 'mate' ? val : undefined,
    pv: t.slice(pvi + 1),
  }
}

export class UciEngine {
  readonly optionSpecs = new Map<string, OptionSpec>()
  private listeners = new Set<(line: string) => void>()
  private chain: Promise<unknown> = Promise.resolve()
  private searching = false
  private dead = false

  constructor(private transport: Transport) {
    transport.onMessage((line) => {
      for (const l of [...this.listeners]) l(typeof line === 'string' ? line : String(line))
    })
  }

  private waitFor(pred: (l: string) => boolean, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(h)
        reject(new EngineTimeoutError())
      }, timeoutMs)
      const h = (l: string) => {
        if (pred(l)) {
          clearTimeout(timer)
          this.listeners.delete(h)
          resolve(l)
        }
      }
      this.listeners.add(h)
    })
  }

  async init(timeoutMs = 20000): Promise<void> {
    const spec = (l: string) => {
      const m = /^option name (.+?) type spin default \S+ min (-?\d+) max (-?\d+)/.exec(l)
      if (m) this.optionSpecs.set(m[1], { min: Number(m[2]), max: Number(m[3]) })
    }
    this.listeners.add(spec)
    const ok = this.waitFor((l) => l === 'uciok', timeoutMs)
    this.transport.send('uci')
    await ok
    this.listeners.delete(spec)
    await this.ready(timeoutMs)
  }

  async ready(timeoutMs = 10000): Promise<void> {
    const ok = this.waitFor((l) => l === 'readyok', timeoutMs)
    this.transport.send('isready')
    await ok
  }

  setOption(name: string, value: string | number | boolean) {
    let v = value
    const spec = this.optionSpecs.get(name)
    if (typeof v === 'number' && spec) {
      if (spec.min !== undefined) v = Math.max(spec.min, v)
      if (spec.max !== undefined) v = Math.min(spec.max, v)
    }
    this.transport.send(`setoption name ${name} value ${v}`)
  }

  newGame() {
    this.transport.send('ucinewgame')
  }

  stop() {
    if (this.searching) this.transport.send('stop')
  }

  search(fen: string, opts: SearchOptions = {}): Promise<SearchResult> {
    const run = async (): Promise<SearchResult> => {
      if (this.dead) throw new Error('Engine terminated')
      const multipv = opts.multipv ?? 1
      this.setOption('MultiPV', multipv)
      this.transport.send(`position fen ${fen}`)
      const go = ['go']
      if (opts.depth) go.push('depth', String(opts.depth))
      if (opts.movetime) go.push('movetime', String(opts.movetime))
      if (opts.nodes) go.push('nodes', String(opts.nodes))
      if (go.length === 1) go.push('depth', '12')
      const best = new Map<number, InfoLine>()
      const onInfo = (l: string) => {
        const info = parseInfo(l)
        if (!info) return
        const prev = best.get(info.multipv)
        if (!prev || info.depth >= prev.depth) best.set(info.multipv, info)
        opts.onInfo?.([...best.values()].sort((a, b) => a.multipv - b.multipv))
      }
      this.listeners.add(onInfo)
      this.searching = true
      const timeout = opts.timeoutMs ?? (opts.movetime ? opts.movetime + 15000 : 30000)
      const done = this.waitFor((l) => l.startsWith('bestmove'), timeout)
      this.transport.send(go.join(' '))
      try {
        const line = await done
        const m = /^bestmove (\S+)/.exec(line)
        const bm = m && m[1] !== '(none)' && m[1] !== '0000' ? m[1] : null
        return { bestmove: bm, lines: [...best.values()].sort((a, b) => a.multipv - b.multipv) }
      } catch (e) {
        // Recover: ask the engine to stop and drain, so the next search starts clean.
        this.transport.send('stop')
        try { await this.waitFor((l) => l.startsWith('bestmove'), 3000) } catch { /* engine unresponsive */ }
        throw e
      } finally {
        this.searching = false
        this.listeners.delete(onInfo)
      }
    }
    // Stop whatever is running so the queue drains quickly.
    this.stop()
    const p = this.chain.then(run, run)
    this.chain = p.catch(() => undefined)
    return p
  }

  terminate() {
    this.dead = true
    try { this.transport.send('quit') } catch { /* ignore */ }
    this.transport.terminate()
  }
}

/** Convert a score to centipawns from White's point of view, capping mates. */
export function lineToWhiteCp(line: InfoLine, whiteToMove: boolean): number {
  const sign = whiteToMove ? 1 : -1
  if (line.mate !== undefined) {
    const m = line.mate
    const mag = 10000 - Math.min(Math.abs(m), 100) * 10
    return sign * (m > 0 ? mag : -mag)
  }
  return sign * (line.cp ?? 0)
}
