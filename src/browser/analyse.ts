/** Understanding a page's text. Everything here works on the device; an AI provider, when there is one, only writes it up better. Pure. */
import { terms } from '@/research/engine'
import type { PageContent } from './types'

type Block = PageContent['blocks'][number]
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
export const bodyOf = (c: PageContent, max = 9000) => cut(c.blocks.map((b) => (b.h ? `\n# ${b.text}` : b.text)).join('\n').trim(), max)
export const outline = (c: PageContent) => c.blocks.filter((b): b is Block & { h: number } => !!b.h)
/** “Home | Enquiry | Site Map” */
export const isMenu = (s: string) => { const n = s.match(/\|/g)?.length ?? 0; return n > 2 || n > 1 && s.length < 80 }
export const BOILER = /all rights reserved|copyright|&copy;|©|powered by|(?:we|site|website) uses? cookies|accept (?:all )?cookies/i
/** Each paragraph with the heading it stands under. */
const parts = (c: PageContent) => { let under = ''; return c.blocks.flatMap((b, i) => { if (BOILER.test(b.text) || isMenu(b.text)) return []; if (b.h) { under = b.text; return [] } return [{ i, under, text: b.text }] }) }
const sentences = (s: string) => (BOILER.test(s) ? '' : s).match(/(?:[^.!?।]|[.!?](?=[^\s.!?]))+(?:[.!?।]+(?=\s|$)|$)/g)?.map((x) => x.trim()).filter((x) => x.length > 35 && x.length < 420) ?? []

const weigh = (c: PageContent) => { const n = new Map<string, number>(); for (const b of c.blocks) for (const t of terms(b.text)) n.set(t, (n.get(t) ?? 0) + (b.h ? 3 : 1)); for (const t of terms(c.title)) n.set(t, (n.get(t) ?? 0) + 4); return n }
/** The words the page keeps coming back to, in the form the page uses. */
export function topics(c: PageContent, max = 6): string[] {
  const w = weigh(c), form = new Map<string, string>(); for (const b of [{ text: c.title }, ...c.blocks]) for (const raw of b.text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'-]*/gu) ?? []) { const [t] = terms(raw); if (t && !form.has(t)) form.set(t, raw.toLowerCase()) }
  return [...w].filter(([t, n]) => n >= 3 && !/^\d+$/.test(t)).sort((a, b) => b[1] - a[1]).slice(0, max).map(([t]) => form.get(t) ?? t)
}
/** The sentences that carry the most of the page's own subject, in page order. Quotes only: nothing is reworded. */
export function keyPoints(c: PageContent, max = 5): string[] {
  const w = weigh(c), all = parts(c).flatMap((p, at) => sentences(p.text).map((s, k) => { const t = terms(s); return { s, at, k, score: t.reduce((a, x) => a + (w.get(x) ?? 0), 0) / Math.sqrt(t.length + 4) * (at < 3 ? 1.35 : 1) } }))
  const out: typeof all = []; for (const x of [...all].sort((a, b) => b.score - a.score)) { const t = new Set(terms(x.s)); if (out.some((o) => { const u = terms(o.s); return u.filter((y) => t.has(y)).length > Math.min(u.length, t.size) * .6 })) continue; out.push(x); if (out.length >= max) break }
  return out.sort((a, b) => a.at - b.at || a.k - b.k).map((x) => x.s)
}
export interface Found { under: string; text: string }
const MAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g, PHONE = /\+?\(?\d[\d ()-]{6,16}\d/g
/** Where the page talks about something. Contact details get their own search: they rarely sit next to the word “contact”. */
/** “remove” and “removing” are the same thing to someone asking. */
const stem = (w: string) => (w.length > 4 ? w.replace(/(?:ing|ed|es|e|s)$/, '') : w)
export function findIn(c: PageContent, q: string, max = 4): { found: Found[]; links: PageContent['links'] } {
  const want = terms(q), links = c.links.filter((l) => { const t = terms(l.text); return want.length > 0 && want.every((w) => t.includes(w)) }).slice(0, 4)
  if (/\b(?:contact|phone|email|e-mail|address|reach)\b|தொடர்பு/i.test(q)) {
    // “phone number” wants numbers, “email” wants addresses; both when only one kind is known
    const only = /\b(?:phone|call|mobile)\b/i.test(q) && c.blocks.some((b) => /\b(?:phone|ph|call|tel|telephone|mobile|mob)\b/i.test(b.text) && b.text.match(PHONE)) ? (x: string) => !x.includes('@') : /\be-?mail\b/i.test(q) ? (x: string) => x.includes('@') : null
    const got = [...new Set([...c.contacts, ...c.blocks.flatMap((b) => [...(b.text.match(MAIL) ?? []), ...(/\b(?:phone|ph|call|tel|telephone|mobile|mob|whatsapp)\b/i.test(b.text) ? b.text.match(PHONE) ?? [] : [])])])].map((x) => x.trim()).filter((x) => (only ? only(x) : true)).slice(0, 8), more = c.links.filter((l) => /\b(?:contact|get in touch|support|help)\b/i.test(l.text)).slice(0, 3)
    const said = parts(c).filter((p) => /\bcontact|get in touch|reach us\b/i.test(`${p.under}`) && p.text.length > 20).slice(0, 2).map(({ under, text }) => ({ under, text: cut(text, 260) }))
    if (got.length || more.length || said.length) return { found: [...(got.length ? [{ under: 'Contact details on this page', text: got.join(', ') }] : []), ...said], links: more }
  }
  if (!want.length) return { found: [], links: [] }
  const scored = parts(c).map((p) => { const t = new Set(terms(p.text).map(stem)), u = new Set(terms(p.under).map(stem)); return { p, n: want.filter((w) => t.has(stem(w))).length + want.filter((w) => u.has(stem(w))).length * .6 } }).filter((x) => x.n >= Math.max(1, want.length * .5)).sort((a, b) => b.n - a.n || a.p.i - b.p.i).slice(0, max)
  return { found: scored.map(({ p }) => ({ under: p.under, text: cut(p.text, 320) })), links }
}
/** Words sites use for the same place. */
const SAME: string[][] = [['contact', 'contacts', 'enquiry', 'inquiry', 'reach', 'touch', 'address', 'phone', 'email'], ['price', 'prices', 'pricing', 'plans', 'cost', 'rates'], ['about', 'company', 'who', 'profile'], ['job', 'jobs', 'career', 'careers', 'vacancies', 'hiring'], ['help', 'support', 'faq', 'faqs'], ['product', 'products', 'shop', 'store', 'catalogue', 'catalog'], ['login', 'signin', 'account'], ['news', 'blog', 'press', 'updates'], ['team', 'people', 'directors', 'board', 'management'], ['branch', 'branches', 'location', 'locations', 'map']]
const bare = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? []).filter((w) => !/^(?:the|a|an|us|our|of|and|for|to|page|section|link|here|this|site|website|in|on|more|all)$/.test(w))
const root = (w: string) => w.replace(/(?:ies)$/, 'y').replace(/(?<=\w{3})s$/, '')
/** How well a label names what was asked for: 0 not at all, about 2 exactly. */
export function names(label: string, want: string): number {
  const w = bare(want), l = bare(label).map(root); if (!w.length || !l.length) return 0
  let n = 0; for (const x of w) { if (l.includes(root(x))) { n += 1; continue } if (root(x).length >= 5 && l.some((y) => y.startsWith(root(x)))) { n += .9; continue } const kin = SAME.find((g) => g.includes(x) || g.map(root).includes(root(x)))?.map(root); if (kin && l.some((y) => kin.includes(y))) n += .35; else return 0 }
  return n / w.length + Math.min(1, w.length / l.length)
}
/** The link, or the section of this page, that best matches. A page named for it beats a mention. */
export function place(c: PageContent, want: string): { link?: PageContent['links'][number]; section?: Block & { at: number }; score: number } {
  const links = c.links.map((l) => { let tail = ''; try { const u = new URL(l.url); tail = `${u.pathname.split('/').filter(Boolean).at(-1) ?? ''} ${[...u.searchParams.values()].join(' ')}`.replace(/[-_.]|html?|php/g, ' ') } catch { /* text only */ } return { l, s: Math.max(names(l.text, want), names(tail, want) * .85) } }).sort((a, b) => b.s - a.s)[0]
  const heads = c.blocks.map((b, at) => ({ b: { ...b, at }, s: b.h ? names(b.text, want) * .9 : 0 })).sort((a, b) => b.s - a.s)[0]
  if (links?.s && links.s >= (heads?.s ?? 0)) return { link: links.l, score: links.s }
  return heads?.s ? { section: heads.b, score: heads.s } : { score: 0 }
}
const PRICE = /(?:₹|Rs\.?|INR|\$|US\$|€|£)\s?\d[\d,]*(?:\.\d{1,2})?/gi
/** Side by side, from the pages' own words. Prices are listed as printed, not judged. */
export function compare(pages: PageContent[]): string {
  const t = pages.map((p) => topics(p, 12)), both = t[0].filter((x) => t.every((y) => y.includes(x))).slice(0, 5)
  return [...pages.map((p, i) => { const prices = [...new Set(bodyOf(p, 20_000).match(PRICE) ?? [])].slice(0, 4), own = t[i].filter((x) => !both.includes(x)).slice(0, 5), top = keyPoints(p, 2); return `${i + 1}. ${cut(p.title, 90)}\n${prices.length ? `   Prices shown: ${prices.join(', ')}\n` : ''}${own.length ? `   Only here: ${own.join(', ')}\n` : ''}${top.map((s) => `   • ${cut(s, 200)}`).join('\n')}` }), both.length ? `All of them talk about ${both.join(', ')}.` : ''].filter(Boolean).join('\n\n')
}
/** Text of a page that asks a person to prove they are one. Bobo never answers those. */
export const humanCheck = (c: PageContent) => /challenge to confirm this search was made by a human/i.test(bodyOf(c, 20_000)) || c.blocks.length < 25 && /verify (?:that )?you(?:'| a)?re (?:a )?human|i'?m not a robot|unusual traffic from your|complete the (?:security check|captcha)|checking if the site connection is secure/i.test(bodyOf(c, 3000))
