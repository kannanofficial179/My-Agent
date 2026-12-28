/** Matching food names the way people type them: "thayir sadham", "idly", "kolambu", "தயிர் சாதம்". */
const TA: Record<string, string> = { அ: 'a', ஆ: 'a', இ: 'i', ஈ: 'i', உ: 'u', ஊ: 'u', எ: 'e', ஏ: 'e', ஐ: 'ai', ஒ: 'o', ஓ: 'o', ஔ: 'au', க: 'k', ங: 'n', ச: 's', ஞ: 'n', ட: 't', ண: 'n', த: 't', ந: 'n', ப: 'p', ம: 'm', ய: 'y', ர: 'r', ல: 'l', வ: 'v', ழ: 'l', ள: 'l', ற: 'r', ன: 'n', ஜ: 'j', ஷ: 's', ஸ: 's', ஹ: 'h', ஃ: '' }
const SIGN: Record<string, string> = { 'ா': 'a', 'ி': 'i', 'ீ': 'i', 'ு': 'u', 'ூ': 'u', 'ெ': 'e', 'ே': 'e', 'ை': 'ai', 'ொ': 'o', 'ோ': 'o', 'ௌ': 'au', '்': '' }
export const isTamil = (s: string) => /[\u0B80-\u0BFF]/.test(s)
export function romanise(s: string): string {
  let out = ''; const c = [...s.normalize('NFC')]
  for (let i = 0; i < c.length; i++) {
    const b = TA[c[i]]; if (b === undefined) { if (SIGN[c[i]] === undefined) out += c[i]; continue }
    const next = SIGN[c[i + 1]]
    if (/[அ-ஔ]/.test(c[i])) out += b
    else if (next !== undefined) { out += b + next; i++ } else out += b + 'a'
  }
  return out
}
export const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’'`]/g, '').replace(/[^\p{L}\p{M}\p{N}%]+/gu, ' ').trim()
/** Spelling differences that mean nothing in Tamil written with English letters fall away here. */
export const sound = (s: string) => (isTamil(s) ? romanise(s) : s).toLowerCase()
  .replace(/zh/g, 'l').replace(/tch|ch|sh/g, 's').replace(/[gkqc]h?/g, 'k').replace(/[tdT]h?/g, 't').replace(/[bp]h?/g, 'p').replace(/ph|f/g, 'p').replace(/w/g, 'v').replace(/j|z/g, 's').replace(/x/g, 'ks')
  .replace(/ee|ii|ea/g, 'i').replace(/oo|uu/g, 'u').replace(/aa+/g, 'a').replace(/y\b/g, 'i').replace(/ae/g, 'e').replace(/(.)\1+/g, '$1').replace(/h/g, '')
/** Edits between two words, giving up past `max`. */
export function edits(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]; let best = i
    for (let j = 1; j <= b.length; j++) { next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, next[j]) }
    if (best > max) return max + 1
    row = next
  }
  return row[b.length]
}
export const near = (a: string, b: string) => { const n = Math.min(a.length, b.length), max = n >= 7 ? 2 : n >= 4 ? 1 : 0; return max > 0 && edits(a, b, max) <= max }
