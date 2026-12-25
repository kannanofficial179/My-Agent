/** A small XML reader for Office files. Works in a worker, where DOMParser does not exist. Entities beyond the five standard ones and DTDs are ignored on purpose. */
export interface XNode { name: string; attrs: Record<string, string>; kids: (XNode | string)[] }

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
export const decode = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex: string, dec: string, name: string) => {
  const code = hex ? parseInt(hex, 16) : dec ? +dec : 0
  if (code) return code <= 0x10ffff ? String.fromCodePoint(code) : ''
  return NAMED[name] ?? all
})
export const escapeXml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const local = (n: string) => n.slice(n.indexOf(':') + 1)

export function attrsOf(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of raw.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { const v = decode(m[2] ?? m[3] ?? ''); out[m[1]] = v; out[local(m[1])] ??= v }
  return out
}

/** Names come back without their namespace prefix ("w:p" → "p"). Throws when the document is cut off or badly nested. */
export function parseXml(text: string): XNode {
  const root: XNode = { name: '', attrs: {}, kids: [] }; const stack = [root]
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  let m: RegExpExecArray | null; let end = 0
  while ((m = re.exec(text))) {
    if (m.index !== end) throw new Error('damaged XML')
    end = re.lastIndex
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) top.kids.push(m[1])
    else if (m[2]) { if (stack.length < 2 || top.name !== local(m[2])) throw new Error('damaged XML'); stack.pop() }
    else if (m[3]) { const n: XNode = { name: local(m[3]), attrs: attrsOf(m[4]), kids: [] }; top.kids.push(n); if (!m[5]) stack.push(n) }
    else if (m[6] && stack.length > 1) top.kids.push(decode(m[6]))
  }
  if (stack.length !== 1 || end !== text.length) throw new Error('damaged XML')
  return root
}
export const kids = (n: XNode | undefined, name?: string): XNode[] => (n?.kids.filter((k): k is XNode => typeof k !== 'string' && (!name || k.name === name)) ?? [])
export const kid = (n: XNode | undefined, ...path: string[]): XNode | undefined => path.reduce<XNode | undefined>((x, p) => kids(x, p)[0], n)
export function* walk(n: XNode): Generator<XNode> { for (const k of kids(n)) { yield k; yield* walk(k) } }
