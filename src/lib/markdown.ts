/** Markdown as data. The chat draws it with React elements and the file makers turn it into Word, PDF and slides, so there is one reader and never any raw HTML. */
export type Inline = { t: 'text' | 'bold' | 'italic' | 'strike' | 'code' | 'math'; v: string } | { t: 'link'; v: string; href: string } | { t: 'br' }
export type MdBlock =
  | { t: 'heading'; level: number; text: string }
  | { t: 'para' | 'quote'; text: string }
  | { t: 'list'; ordered: boolean; start: number; items: { depth: number; text: string }[] }
  | { t: 'code'; lang: string; text: string }
  | { t: 'table'; head: string[]; rows: string[][]; right: boolean[] }
  | { t: 'math'; text: string }
  | { t: 'hr' }

const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
const RULE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/
const ITEM = /^(\s*)(?:([-*+•])|(\d{1,3})[.)])\s+(.*)$/

export function parseMarkdown(src: string): MdBlock[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n'); const out: MdBlock[] = []; let para: string[] = []
  const flush = () => { if (para.length) out.push({ t: 'para', text: para.join('\n') }); para = [] }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; let m: RegExpExecArray | null
    if ((m = /^\s*(```+|~~~+)\s*([\w+#.-]*)/.exec(l))) {
      flush(); const body: string[] = []; const fence = m[1]
      while (++i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i])
      out.push({ t: 'code', lang: m[2], text: body.join('\n') })
    } else if (/^\s*(?:\$\$|\\\[)/.test(l)) {
      flush(); const close = l.trim().startsWith('$$') ? '$$' : '\\]'; let body = l.trim().slice(2)
      while (!body.includes(close) && ++i < lines.length) body += `\n${lines[i]}`
      out.push({ t: 'math', text: body.split(close)[0].trim() })
    } else if ((m = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l))) { flush(); out.push({ t: 'heading', level: m[1].length, text: m[2] }) }
    else if (l.includes('|') && RULE.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('-')) {
      flush(); const head = cells(l); const right = cells(lines[i + 1]).map((c) => /^[^:].*:$|^-+:$/.test(c)); const rows: string[][] = []; i++
      while (i + 1 < lines.length && lines[i + 1].includes('|') && lines[i + 1].trim()) { const r = cells(lines[++i]); rows.push(head.map((_, k) => r[k] ?? '')) }
      out.push({ t: 'table', head, rows, right })
    } else if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(l)) { flush(); out.push({ t: 'hr' }) }
    else if (/^\s*>/.test(l)) { flush(); const q = [l.replace(/^\s*>\s?/, '')]; while (/^\s*>/.test(lines[i + 1] ?? '')) q.push(lines[++i].replace(/^\s*>\s?/, '')); out.push({ t: 'quote', text: q.join('\n') }) }
    else if ((m = ITEM.exec(l))) {
      flush(); const ordered = !!m[3]; const list: Extract<MdBlock, { t: 'list' }> = { t: 'list', ordered, start: +(m[3] ?? 1), items: [] }; i--
      while (i + 1 < lines.length) {
        const n = ITEM.exec(lines[i + 1])
        if (n) { const depth = Math.min(3, Math.floor(n[1].length / 2)); if (!depth && list.items.length && !!n[3] !== ordered) break; list.items.push({ depth, text: n[4] }); i++ }
        else if (/^\s{2,}\S/.test(lines[i + 1]) && list.items.length) { list.items[list.items.length - 1].text += `\n${lines[++i].trim()}` }
        else if (!lines[i + 1].trim() && ITEM.test(lines[i + 2] ?? '')) i++
        else break
      }
      out.push(list)
    } else if (!l.trim()) flush()
    else para.push(l)
  }
  flush(); return out
}

const safeHref = (h: string) => (/^(https?:|mailto:)/i.test(h) ? h : '')
/** Bold, italics, code, links and maths inside one line of text. Only web and mail links are live; anything else stays as words. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = []; let rest = 0
  const plain = (s: string) => s.split('\n').forEach((p, i) => { if (i) out.push({ t: 'br' }); if (p) out.push({ t: 'text', v: p.replace(/\\([\\`*_{}[\]()#+.!|$~-])/g, '$1') }) })
  const re = /`([^`\n]+)`|\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*|(?<!\w)__([^_\n]+)__(?!\w)|(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])|(?<!\w)_([^\s_](?:[^_\n]*[^\s_])?)_(?!\w)|~~([^~\n]+)~~|!?\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\\\((.+?)\\\)|(?<![\w$\\])\$(?!\s)([^$\n]*[\\^_{=][^$\n]*?)(?<!\s)\$(?![\w$])|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"”’])/g
  for (const m of text.matchAll(re)) {
    plain(text.slice(rest, m.index)); rest = m.index + m[0].length
    if (m[1]) out.push({ t: 'code', v: m[1] })
    else if (m[2] ?? m[3]) out.push({ t: 'bold', v: m[2] ?? m[3] })
    else if (m[4] ?? m[5]) out.push({ t: 'italic', v: m[4] ?? m[5] })
    else if (m[6]) out.push({ t: 'strike', v: m[6] })
    else if (m[8]) { const href = safeHref(m[8]); if (href) out.push({ t: 'link', v: m[7] || href, href }); else plain(m[7]) }
    else if (m[9] ?? m[10]) out.push({ t: 'math', v: m[9] ?? m[10] })
    else out.push({ t: 'link', v: m[11], href: m[11] })
  }
  plain(text.slice(rest)); return out
}
export const plainText = (md: string) => parseInline(md).map((x) => (x.t === 'br' ? '\n' : x.v)).join('')
/** Whether a reply was written as Markdown. Hobbay's own short replies use line breaks and "1. …" lists, which plain text already shows well. */
export const looksRich = (s: string) => /(^|\n)\s{0,3}(?:#{1,6} \S|```|~~~|\$\$|> )|\*\*\S[^*\n]*\*\*|`[^`\n]+`|\n\s*\|?[ :-]*-{3,}[ :|-]*\|/.test(s)

// ---------------------------------------------------------------- sections of a document
export interface Section { title: string; body: string }
/** A document as its title, what comes before the first "##", and its sections. */
export function sectionsOf(md: string): { title: string; lead: string; sections: Section[] } {
  let title = ''; const lead: string[] = []; const sections: { title: string; body: string[] }[] = []; let fence = false
  for (const l of md.split('\n')) {
    if (/^\s*```/.test(l)) fence = !fence
    const h = fence ? null : /^(#{1,2})\s+(.+?)\s*$/.exec(l)
    if (h?.[1] === '#' && !title && !sections.length) title = h[2]
    else if (h) sections.push({ title: h[2], body: [] })
    else (sections[sections.length - 1]?.body ?? lead).push(l)
  }
  return { title, lead: lead.join('\n').trim(), sections: sections.map((s) => ({ title: s.title, body: s.body.join('\n').trim() })) }
}
export const joinSections = (d: { title: string; lead: string; sections: Section[] }) => [`# ${d.title}`, d.lead, ...d.sections.map((s) => `## ${s.title}\n\n${s.body}`.trim())].filter(Boolean).join('\n\n') + '\n'
export const mdTable = (head: string[], rows: string[][], right: number[] = []) => { const e = (c: string) => c.replace(/\|/g, '\\|').replace(/\n/g, ' '); return [`| ${head.map(e).join(' | ')} |`, `| ${head.map((_, i) => (right.includes(i) ? '---:' : '---')).join(' | ')} |`, ...rows.map((r) => `| ${r.map(e).join(' | ')} |`)].join('\n') }
