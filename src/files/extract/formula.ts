/** Works out simple formulas that were saved without a result: + - * / ( ), cell references and SUM, AVERAGE, MIN, MAX, COUNT, SUMIF. Anything else is left alone. */
import type { Cell, Sheet } from '../types'
import { colIndex } from './office'

type Val = number | string | null
const GIVE_UP = Symbol('unsupported')

export function evaluate(formula: string, sheet: Sheet, sheets: Sheet[], pending: Set<string>): Cell | undefined {
  const toks = formula.replace(/^=/, '').match(/'[^']+'!\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?|[A-Za-z_][\w.]*!\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?|\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|[A-Z]+(?=\()|\d+(?:\.\d+)?%?|"[^"]*"|[-+*/(),&]|\S/g) ?? []
  let i = 0
  const fail = (): never => { throw GIVE_UP }
  const range = (t: string): Val[] => {
    const bang = t.lastIndexOf('!'); const s = bang > 0 ? sheets.find((x) => x.name === t.slice(0, bang).replace(/^'|'$/g, '')) : sheet; if (!s) return fail()
    const [a, b = a] = t.slice(bang + 1).replace(/\$/g, '').split(':'); const at = (x: string) => { const m = /^([A-Z]+)(\d+)$/.exec(x); return m ? [colIndex(m[1]), +m[2]] : fail() }
    const [c1, r1] = at(a), [c2, r2] = at(b); const out: Val[] = []
    for (let r = r1; r <= Math.min(r2, s.rows.length); r++) for (let c = c1; c <= c2; c++) { if (pending.has(`${s.name}!${c},${r}`)) return fail(); const v = s.rows[r - 1]?.[c] ?? null; out.push(typeof v === 'boolean' ? +v : v) }
    return out
  }
  const isRef = (t?: string) => !!t && /(?:^|!)\$?[A-Z]{1,3}\$?\d+(?::|$)/.test(t)
  const num = (v: Val): number => (typeof v === 'number' ? v : v === null ? 0 : fail())
  const call = (name: string): number => {
    i++                                                             // "("
    const args: Val[][] = []
    while (toks[i] !== ')') { if (i >= toks.length) return fail(); if (isRef(toks[i]) && /^[,)]$/.test(toks[i + 1] ?? '')) args.push(range(toks[i++])); else if (toks[i]?.startsWith('"')) args.push([toks[i++].slice(1, -1)]); else args.push([expr()]); if (toks[i] === ',') i++ }
    i++
    const n = args.flat().filter((x): x is number => typeof x === 'number')
    switch (name) {
      case 'SUM': return n.reduce((a, b) => a + b, 0)
      case 'AVERAGE': return n.length ? n.reduce((a, b) => a + b, 0) / n.length : fail()
      case 'MIN': return n.length ? Math.min(...n) : 0
      case 'MAX': return n.length ? Math.max(...n) : 0
      case 'COUNT': return n.length
      case 'SUMIF': { const [keys, [want], sums = keys] = args; if (want === undefined || /^[<>=]/.test(String(want))) return fail(); return keys.reduce<number>((a, k, x) => (String(k ?? '').toLowerCase() === String(want ?? '').toLowerCase() ? a + (typeof sums[x] === 'number' ? (sums[x] as number) : 0) : a), 0) }
      default: return fail()
    }
  }
  const atom = (): number => {
    const t = toks[i]
    if (t === '-') { i++; return -atom() }
    if (t === '+') { i++; return atom() }
    if (t === '(') { i++; const v = expr(); if (toks[i++] !== ')') return fail(); return v }
    if (t && /^[A-Z]+$/.test(t) && toks[i + 1] === '(') { i++; return call(t) }
    if (isRef(t)) { i++; const r = range(t); return r.length <= 1 ? num(r[0] ?? null) : fail() }
    if (t && /^\d/.test(t)) { i++; return t.endsWith('%') ? parseFloat(t) / 100 : +t }
    return fail()
  }
  const term = (): number => { let v = atom(); while (toks[i] === '*' || toks[i] === '/') { const op = toks[i++]; const r = atom(); if (op === '/' && !r) return fail(); v = op === '*' ? v * r : v / r } return v }
  function expr(): number { let v = term(); while (toks[i] === '+' || toks[i] === '-') { const op = toks[i++]; const r = term(); v = op === '+' ? v + r : v - r } return v }
  try { const v = expr(); return i === toks.length && Number.isFinite(v) ? Math.round(v * 1e10) / 1e10 : undefined } catch (e) { if (e === GIVE_UP) return undefined; throw e }
}

/** Fills in what it can (a formula may depend on another one) and returns the cells it could not. */
export function evaluateMissing(sheets: Sheet[], missing: { sheet: Sheet; cell: string }[]): string[] {
  const place = (m: { sheet: Sheet; cell: string }) => { const x = /^([A-Z]+)(\d+)$/.exec(m.cell)!; return { c: colIndex(x[1]), r: +x[2], key: `${m.sheet.name}!${colIndex(x[1])},${x[2]}` } }
  const pending = new Set(missing.map((m) => place(m).key)); let left = missing
  for (let moved = true; moved && left.length;) {
    moved = false
    left = left.filter((m) => {
      const v = evaluate(m.sheet.formulas![m.cell], m.sheet, sheets, pending); if (v === undefined) return true
      const { c, r, key } = place(m); const row = (m.sheet.rows[r - 1] ??= []); while (row.length < c) row.push(null)
      row[c] = v; pending.delete(key); moved = true; return false
    })
  }
  return left.map((m) => `${m.sheet.name}!${m.cell}`)
}
