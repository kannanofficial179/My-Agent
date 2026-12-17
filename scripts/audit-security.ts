// Checks the PRODUCTION build in dist/ (run after `npm run build`): no source maps, no secrets, crawler files and security headers present, no internal files published.
// Exit code 1 when something fails. It reports what it checked; it cannot prove the absence of every possible leak.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { blockedBots, vercelHeaders, type Bots, type Policy } from '../security/lib.ts'

const root = resolve(import.meta.dirname, '..'); const dist = join(root, 'dist')
if (!existsSync(dist)) { console.error('dist/ not found. Run `npm run build` first.'); process.exit(1) }
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p] })
const files = walk(dist); const rel = (f: string) => f.slice(dist.length + 1).replace(/\\/g, '/')
const text = (f: string) => readFileSync(f, 'utf8')
const code = files.filter((f) => /\.(js|css|html|json|txt|webmanifest)$/.test(f) && statSync(f).size < 12_000_000)
let failed = 0
const check = (ok: boolean, what: string, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? ` — ${detail}` : ''}`); if (!ok) failed++ }

check(!files.some((f) => f.endsWith('.map')), 'no source map files are published', files.filter((f) => f.endsWith('.map')).map(rel).join(', '))
check(!code.some((f) => /(^|\n)\/\/[#@] sourceMappingURL=[^\s`]+\s*$/.test(text(f).trimEnd())), 'no bundle points to a source map')
const SECRET = [/ZOHO_CLIENT_SECRET\s*[:=]\s*["'`][^"'`\s]{6,}/, /API_(BRAVE|TMDB)\s*[:=]\s*["'`][^"'`\s]{6,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bAKIA[0-9A-Z]{16}\b/, /\bsk-[A-Za-z0-9]{32,}/, /\bghp_[A-Za-z0-9]{30,}/, /\bxox[bap]-[A-Za-z0-9-]{20,}/, /client_secret["']?\s*[:=]\s*["'][^"']{8,}/i]
const leaks = code.flatMap((f) => SECRET.filter((r) => r.test(text(f))).map((r) => `${rel(f)} ~ ${r.source.slice(0, 24)}`))
check(!leaks.length, 'no server secret names or key formats in the published files', leaks.join('; '))
const internal = files.map(rel).filter((f) => !f.startsWith('assets/')).filter((f) => /(^|\/)(\.env|README|ROADMAP|SPEC|NOTES|TODO|CHANGELOG|SECURITY)[^/]*$|\.md$|\.log$|(^|\/)\.git/i.test(f))
check(!internal.length, 'no env files, notes, roadmap or repository files are published', internal.join(', '))

const policy = JSON.parse(readFileSync(join(root, 'security/policy.json'), 'utf8')) as Policy; const bots = JSON.parse(readFileSync(join(root, 'security/bots.json'), 'utf8')) as Bots
const robots = existsSync(join(dist, 'robots.txt')) ? text(join(dist, 'robots.txt')) : ''
check(!!robots, 'robots.txt is published')
const missing = blockedBots(policy, bots).filter((b) => !b.endsWith('/') && !/\s/.test(b) && !robots.includes(`User-agent: ${b}\nDisallow: /`))
check(!missing.length, 'robots.txt disallows every crawler the policy blocks', missing.join(', '))
check(!policy.llmsTxt || existsSync(join(dist, 'llms.txt')), 'llms.txt is published when the policy asks for it')
const vj = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as ReturnType<typeof vercelHeaders>
const keys = new Set(vj.headers.flatMap((h) => h.headers.map((x) => x.key)))
for (const k of ['X-Content-Type-Options', 'Referrer-Policy', 'Content-Security-Policy', 'Permissions-Policy', 'X-Frame-Options']) check(keys.has(k), `vercel.json sets ${k}`)
check(JSON.stringify(vj) === JSON.stringify(vercelHeaders(policy)), 'vercel.json matches security/policy.json (run npm run security:gen)')
const html = text(join(dist, 'index.html'))
check(policy.publicDiscovery && policy.searchEngineIndexing ? !/name="robots"/.test(html) : /name="robots" content="noindex/.test(html), 'index.html robots meta matches the indexing policy')
console.log(failed ? `\n${failed} check(s) failed.` : '\nAll build checks passed.'); process.exit(failed ? 1 : 0)
