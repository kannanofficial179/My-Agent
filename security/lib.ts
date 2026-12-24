/**
 * Builds Hobbay's crawler policy files and security headers from security/policy.json and security/bots.json.
 * Pure functions, so the output can be tested. `scripts/gen-security.ts` writes the files.
 * robots.txt and llms.txt are requests. A crawler that ignores them is not stopped by them.
 */
export type Mode = 'block' | 'allow'
export interface Policy {
  publicDiscovery: boolean
  searchEngineIndexing: boolean
  aiCrawlers: { training: Mode; assistants: Mode; search: Mode; scrapers: Mode; allowList: string[] }
  llmsTxt: boolean
  privatePaths: string[]
  headers: { csp: 'enforce' | 'report-only' | 'off'; hsts: boolean }
  rateLimits: Record<string, { limit: number; windowSeconds: number }>
}
export type Bots = Record<'training' | 'assistants' | 'search' | 'scrapers', string[]>

/** Whether anything on the public site may be indexed by search engines. */
export const indexable = (p: Policy) => p.publicDiscovery && p.searchEngineIndexing

/** The crawler tokens this policy blocks. */
export function blockedBots(p: Policy, b: Bots): string[] {
  const allow = new Set(p.aiCrawlers.allowList.map((x) => x.toLowerCase()))
  const out: string[] = []
  for (const k of ['training', 'assistants', 'search', 'scrapers'] as const) if (p.aiCrawlers[k] === 'block') out.push(...b[k])
  return [...new Set(out)].filter((x) => !allow.has(x.toLowerCase()))
}

export function robotsTxt(p: Policy, b: Bots): string {
  const lines = ['# Hobbay crawler policy. These are requests to well-behaved crawlers, not access control.', '']
  const bots = blockedBots(p, b).filter((x) => !x.endsWith('/') && !/\s/.test(x))
  for (const bot of bots) lines.push(`User-agent: ${bot}`, 'Disallow: /', '')
  lines.push('User-agent: *')
  if (!indexable(p)) lines.push('Disallow: /')
  else { lines.push('Allow: /'); for (const x of p.privatePaths) lines.push(`Disallow: ${x}`) }
  return `${lines.join('\n')}\n`
}

export function llmsTxt(p: Policy): string {
  const ai = p.aiCrawlers
  const stance = ai.training === 'block' ? 'Hobbay does not permit its content, designs, text or code to be used to train or fine-tune AI models.' : 'Hobbay permits AI training use of its public pages.'
  return [
    '# Hobbay', '',
    '> Hobbay is a personal assistant app (tasks, notes, music, games and more). The app runs mostly on the visitor’s own device.', '',
    '## Policy for AI systems', '',
    `- ${stance}`,
    `- AI assistants fetching pages for a person: ${ai.assistants === 'block' ? 'not permitted' : 'permitted'}.`,
    `- AI search indexing: ${ai.search === 'block' ? 'not permitted' : 'permitted'}.`,
    '- Copyright © 2026 Hobbay. All rights reserved. Unauthorized copying, reproduction, redistribution or commercial exploitation is prohibited.', '',
    'This file states a policy for crawlers that choose to follow it. It is not a technical barrier.', '',
  ].join('\n')
}

/** Content Security Policy. Allows what Hobbay uses: YouTube embeds, Firebase / Google sign-in, WebRTC, speech and chess engines (WebAssembly workers), and user-chosen plugin services. */
export function csp(): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' blob: https://www.youtube.com https://s.ytimg.com https://apis.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: data: https:",
    "font-src 'self' data:",
    "connect-src 'self' https: wss: ws://127.0.0.1:47821 blob: data:",
    "worker-src 'self' blob:",
    "frame-src https://www.youtube.com https://www.youtube-nocookie.com https://accounts.google.com https://*.firebaseapp.com https://*.web.app",
    "object-src 'none'", "base-uri 'self'", "form-action 'self' https:", "frame-ancestors 'self'", "manifest-src 'self'",
  ].join('; ')
}
/** The parts of the policy that cannot break a feature, always enforced. */
export const BASELINE_CSP = "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self' https:"

export interface HeaderRule { source: string; headers: { key: string; value: string }[] }
export function vercelHeaders(p: Policy): { headers: HeaderRule[] } {
  const all: { key: string; value: string }[] = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
    { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
    { key: 'Content-Security-Policy', value: BASELINE_CSP },
  ]
  if (p.headers.hsts) all.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' })
  if (p.headers.csp === 'report-only') all.push({ key: 'Content-Security-Policy-Report-Only', value: csp() })
  if (p.headers.csp === 'enforce') all[all.findIndex((h) => h.key === 'Content-Security-Policy')] = { key: 'Content-Security-Policy', value: csp() }
  if (!indexable(p)) all.push({ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' })
  return { headers: [
    { source: '/(.*)', headers: all },
    { source: '/api/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }, { key: 'Cache-Control', value: 'no-store' }] },
    { source: '/zoho-callback.html', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }, { key: 'Referrer-Policy', value: 'no-referrer' }] },
  ] }
}

/** The tokens and limits the API guard reads (api/_policy.js). */
export function apiPolicyModule(p: Policy, b: Bots): string {
  const tokens = blockedBots(p, b)
  return `// Generated by scripts/gen-security.ts from security/policy.json. Do not edit by hand.\nexport const BLOCKED_AGENTS = ${JSON.stringify(tokens)}\nexport const LIMITS = ${JSON.stringify(p.rateLimits)}\n`
}

/** Meta tag for the page head, matching the indexing policy. */
export const robotsMeta = (p: Policy) => (indexable(p) ? '' : '<meta name="robots" content="noindex, nofollow, noarchive" />')
