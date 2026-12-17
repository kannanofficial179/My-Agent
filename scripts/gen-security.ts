// Writes the crawler policy files, security headers and API guard policy from security/policy.json. Run by `npm run security:gen` and every build.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { apiPolicyModule, llmsTxt, robotsTxt, vercelHeaders, type Bots, type Policy } from '../security/lib.ts'

const root = resolve(import.meta.dirname, '..')
const read = <T>(f: string) => JSON.parse(readFileSync(resolve(root, f), 'utf8')) as T
const policy = read<Policy>('security/policy.json'); const bots = read<Bots>('security/bots.json')
const put = (f: string, text: string) => { const p = resolve(root, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text) }
put('public/robots.txt', robotsTxt(policy, bots))
if (policy.llmsTxt) put('public/llms.txt', llmsTxt(policy))
put('vercel.json', `${JSON.stringify(vercelHeaders(policy), null, 2)}\n`)
put('api/_policy.js', apiPolicyModule(policy, bots))
console.log('security files written')
