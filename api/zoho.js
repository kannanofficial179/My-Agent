// Tiny read-only relay for Zoho Mail. Zoho's mail API does not allow calls straight from a web page (the browser blocks them),
// so the app asks this function, which forwards the request to Zoho with the user's own access token and returns the answer.
// It stores and logs nothing, only talks to mail.zoho.<region>, only reads accounts / message lists, and needs the token to work.
const DCS = new Set(['com', 'in', 'eu', 'com.au', 'jp'])
const ALLOWED = /^\/accounts(\/[A-Za-z0-9_-]+\/messages\/view)?(\?[A-Za-z0-9=&_.%-]*)?$/

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store')
  if (req.method !== 'GET') { res.status(405).json({ error: 'method not allowed' }); return }
  const { dc, p } = req.query
  if (!DCS.has(dc) || typeof p !== 'string' || !ALLOWED.test(p)) { res.status(400).json({ error: 'bad request' }); return }
  const auth = req.headers.authorization
  if (!auth || !auth.startsWith('Zoho-oauthtoken ')) { res.status(401).json({ error: 'missing token' }); return }
  try {
    const r = await fetch(`https://mail.zoho.${dc}/api${p}`, { headers: { Authorization: auth, Accept: 'application/json' } })
    const body = await r.text()
    res.status(r.status).setHeader('content-type', 'application/json').send(body)
  } catch {
    res.status(502).json({ error: 'could not reach Zoho' })
  }
}
