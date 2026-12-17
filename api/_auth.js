// Verifies a Firebase ID token on the server (RS256, Google's public keys), so a request can be tied to a stable account id.
// No Firebase Admin SDK or secret is needed: the check uses Google's published signing certificates.
import { createPublicKey, createVerify, X509Certificate } from 'node:crypto'

const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
let cache = { keys: null, until: 0 }
const b64 = (s) => Buffer.from(s, 'base64url')

async function googleKeys(now) {
  if (cache.keys && cache.until > now) return cache.keys
  const r = await fetch(CERTS_URL, { signal: AbortSignal.timeout(5000) })
  if (!r.ok) throw new Error('certs')
  const certs = await r.json(); const keys = {}
  for (const [kid, pem] of Object.entries(certs)) keys[kid] = new X509Certificate(pem).publicKey
  const age = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1]) || 3600
  cache = { keys, until: now + age * 1000 }
  return keys
}
export const projectId = () => process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || ''

/** Returns { uid } for a valid, unexpired token issued for this project; otherwise null. `keys` can be supplied by tests (kid → public key). */
export async function verifyIdToken(token, { now = Date.now(), keys, project = projectId() } = {}) {
  try {
    if (typeof token !== 'string' || token.length > 4000 || !project) return null
    const [h, p, s] = token.split('.'); if (!h || !p || !s) return null
    const head = JSON.parse(b64(h).toString()); const claims = JSON.parse(b64(p).toString())
    if (head.alg !== 'RS256' || !head.kid) return null
    const key = (keys ?? (await googleKeys(now)))[head.kid]; if (!key) return null
    const pub = typeof key === 'string' ? createPublicKey(key) : key
    if (!createVerify('RSA-SHA256').update(`${h}.${p}`).verify(pub, b64(s))) return null
    const sec = Math.floor(now / 1000)
    if (claims.aud !== project || claims.iss !== `https://securetoken.google.com/${project}`) return null
    if (!(claims.exp > sec) || !(claims.iat <= sec + 300) || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128) return null
    return { uid: claims.sub }
  } catch { return null }
}
export const bearer = (req) => { const a = String(req.headers?.authorization || ''); return a.startsWith('Bearer ') ? a.slice(7) : '' }
