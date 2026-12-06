/** Safe arithmetic for questions like "what is 15 percent of 240" or "12 * (3 + 4)". No eval — a tiny parser. */
const WORDS: [RegExp, string][] = [
  [/\bto the power of\b/g, '^'], [/\bmultiplied by\b|\btimes\b/g, '*'], [/\bdivided by\b|\bover\b/g, '/'], [/\bplus\b|\band\b/g, '+'], [/\bminus\b|\bless\b/g, '-'],
]
export function tryCalc(raw: string): { expr: string; value: number; text: string } | null {
  let t = raw.toLowerCase().replace(/[?=!]+$/, '').replace(/,(?=\d{3})/g, '').trim()
  const lead = /^(what('s| is)|calculate|compute|how much is|solve|work out|tell me)\s+/.test(t)
  t = t.replace(/^(what('s| is)|calculate|compute|how much is|solve|work out|tell me)\s+/, '').replace(/^the (value|result|answer) of\s+/, '').replace(/^the\s+/, '')
  t = t.replace(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)\s*of\s*(\d+(?:\.\d+)?)/g, '($1/100*$2)')
  t = t.replace(/square root of\s*(\d+(?:\.\d+)?)|sqrt\s*\(?\s*(\d+(?:\.\d+)?)\s*\)?/g, (_m, a, b) => `sqrt(${a ?? b})`)
  t = t.replace(/(\d+(?:\.\d+)?)\s*squared/g, '($1^2)').replace(/(\d+(?:\.\d+)?)\s*cubed/g, '($1^3)')
  for (const [re, to] of WORDS) t = t.replace(re, ` ${to} `)
  t = t.replace(/(\d)\s*[x×]\s*(?=[\d(])/g, '$1*').replace(/÷/g, '/').replace(/\*\*/g, '^')
  if (!/^[\d\s.+\-*/^()]*(?:sqrt\([\d.]+\)[\d\s.+\-*/^()]*)*$/.test(t) && !/^[\d\s.+\-*/^()sqrt]+$/.test(t)) return null
  if (!/\d/.test(t) || !(/[+*/^]|sqrt/.test(t) || (/\d\s*-\s*\d/.test(t) && lead))) return null
  const v = evaluate(t); if (v === null || !Number.isFinite(v)) return null
  const value = Math.round(v * 1e10) / 1e10
  return { expr: t.replace(/\s+/g, ' ').trim(), value, text: value.toLocaleString('en-US', { maximumFractionDigits: 10 }) }
}

function evaluate(src: string): number | null {
  const s = src.replace(/\s+/g, ''); let i = 0
  const peek = () => s[i]
  const num = (): number | null => {
    if (s.startsWith('sqrt(', i)) { i += 5; const v = expr(); if (v === null || s[i] !== ')') return null; i++; return v < 0 ? null : Math.sqrt(v) }
    if (peek() === '(') { i++; const v = expr(); if (v === null || s[i] !== ')') return null; i++; return v }
    const m = /^\d+(?:\.\d+)?/.exec(s.slice(i)); if (!m) return null; i += m[0].length; return parseFloat(m[0])
  }
  const unary = (): number | null => { if (peek() === '-') { i++; const v = unary(); return v === null ? null : -v } if (peek() === '+') { i++; return unary() } return power() }
  const power = (): number | null => { const b = num(); if (b === null) return null; if (peek() === '^') { i++; const e = unary(); return e === null ? null : Math.pow(b, e) } return b }
  const term = (): number | null => { let l = unary(); while (l !== null && (peek() === '*' || peek() === '/')) { const op = s[i++]; const r = unary(); if (r === null) return null; if (op === '/' && r === 0) return null; l = op === '*' ? l * r : l / r } return l }
  const expr = (): number | null => { let l = term(); while (l !== null && (peek() === '+' || peek() === '-')) { const op = s[i++]; const r = term(); if (r === null) return null; l = op === '+' ? l + r : l - r } return l }
  const v = expr(); return v !== null && i === s.length ? v : null
}
