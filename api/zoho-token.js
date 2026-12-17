// Long-lasting Zoho sign-in. A "Server-based" Zoho client gives a refresh token that keeps working until you revoke it; exchanging
// it needs the client secret, which stays here on the server (Vercel env ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET) and never reaches the app.
// GET says whether that is set up. POST swaps a sign-in code, or a refresh token, for a fresh access token. Nothing is stored or logged.
import { guard } from './_guard.js'
const DCS = new Set(['com', 'in', 'eu', 'com.au', 'jp'])

export default async function handler(req, res) {
  if (!guard(req, res, 'zoho-token', '')) return
  res.setHeader('cache-control', 'no-store')
  const id = process.env.ZOHO_CLIENT_ID; const secret = process.env.ZOHO_CLIENT_SECRET
  if (req.method === 'GET') { res.status(200).json(id && secret ? { configured: true, clientId: id } : { configured: false }); return }
  if (req.method !== 'POST') { res.status(405).json({ error: 'method not allowed' }); return }
  if (!id || !secret) { res.status(501).json({ error: 'not configured' }); return }
  const { dc, code, refresh_token: refresh, redirect_uri: redirect } = req.body || {}
  const ok = (v) => typeof v === 'string' && v.length > 0 && v.length < 600
  if (!DCS.has(dc) || !(ok(refresh) || (ok(code) && ok(redirect)))) { res.status(400).json({ error: 'bad request' }); return }
  const form = new URLSearchParams(ok(refresh)
    ? { grant_type: 'refresh_token', refresh_token: refresh, client_id: id, client_secret: secret }
    : { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: id, client_secret: secret })
  try {
    const r = await fetch(`https://accounts.zoho.${dc}/oauth/v2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() })
    const d = await r.json()
    if (!d.access_token) { res.status(401).json({ error: d.error || 'Zoho refused the sign-in' }); return }
    res.status(200).json({ access_token: d.access_token, expires_in: Number(d.expires_in) || 3600, refresh_token: d.refresh_token })
  } catch {
    res.status(502).json({ error: 'could not reach Zoho' })
  }
}
