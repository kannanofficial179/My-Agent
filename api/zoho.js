// Tiny read-only relay for Zoho Mail. Zoho's mail API does not allow calls straight from a web page (the browser blocks them),
// so the app asks this function, which forwards the request to Zoho with the user's own access token and returns the answer.
// It stores and logs nothing, only talks to mail.zoho.<region>, only reads accounts / message lists, and needs the token to work.
import { guard } from './_guard.js'
const DCS = new Set(['com', 'in', 'eu', 'com.au', 'jp'])
const ID = '[A-Za-z0-9_-]+'; const Q = '(\\?[A-Za-z0-9=&_.%-]*)?'
const ALLOWED = [
  new RegExp(`^/accounts$`),
  new RegExp(`^/accounts/${ID}/messages/(view|search)${Q}$`),
  new RegExp(`^/accounts/${ID}/folders/${ID}/messages/${ID}/(content|attachmentinfo)${Q}$`),
  new RegExp(`^/accounts/${ID}/folders/${ID}/messages/${ID}/attachments/${ID}${Q}$`),
]

export default async function handler(req, res) {
  if (!guard(req, res, 'zoho', '')) return
  res.setHeader('cache-control', 'no-store')
  if (req.method !== 'GET') { res.status(405).json({ error: 'method not allowed' }); return }
  const { dc, p } = req.query
  if (!DCS.has(dc) || typeof p !== 'string' || !ALLOWED.some((r) => r.test(p))) { res.status(400).json({ error: 'bad request' }); return }
  const auth = req.headers.authorization
  if (!auth || !auth.startsWith('Zoho-oauthtoken ')) { res.status(401).json({ error: 'missing token' }); return }
  try {
    const r = await fetch(`https://mail.zoho.${dc}/api${p}`, { headers: { Authorization: auth, Accept: /\/attachments\//.test(p) ? '*/*' : 'application/json' } })   // Zoho answers 406 if a file is asked for as JSON
    const body = Buffer.from(await r.arrayBuffer())          // attachments are binary
    res.status(r.status).setHeader('content-type', r.headers.get('content-type') || 'application/json')
    const cd = r.headers.get('content-disposition'); if (cd) res.setHeader('content-disposition', cd)
    res.send(body)
  } catch {
    res.status(502).json({ error: 'could not reach Zoho' })
  }
}
