// The shared free allowance (default 10 images per account per day), kept on the server.
// One document per account per day: { uid, date, limit, used, jobs }. Every change is a transaction, so simultaneous requests cannot overspend.
// Charging rule: only images actually generated are charged, once. A reservation holds quota while a request runs and is released by finish()
// (or silently expires after RESERVATION_MS if the function died), so a failed request never costs anything.
import { createSign } from 'node:crypto'

export const RESERVATION_MS = 3 * 60_000
const MAX_JOBS = 60
export const MAX_PER_DAY = 10
export const dailyLimit = () => Math.max(1, Math.min(MAX_PER_DAY, Number(process.env.IMAGE_DAILY_LIMIT) || MAX_PER_DAY))

/** "2026-12-17" in India (Asia/Kolkata), from the server's clock. */
export const istDate = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
/** The next 12:00 AM IST after `now`, as epoch ms. */
export const resetAt = (now = Date.now()) => Date.parse(`${istDate(now)}T00:00:00+05:30`) + 86_400_000

const active = (doc, now) => Object.values(doc.jobs).filter((j) => j.state === 'RESERVED' && j.at + RESERVATION_MS > now).reduce((s, j) => s + j.n, 0)
const view = (doc, now) => { const reserved = active(doc, now); return { limit: doc.limit, used: doc.used, reserved, remaining: Math.max(0, doc.limit - doc.used - reserved), date: doc.date, resetAt: resetAt(now) } }
const fresh = (uid, now) => ({ uid, date: istDate(now), limit: dailyLimit(), used: 0, jobs: {} })
const key = (uid, now) => `imageQuota/${uid}_${istDate(now)}`

/** Current allowance (without changing anything). */
export async function quotaStatus(store, uid, now = Date.now()) {
  const { result } = await store.txn(key(uid, now), (d) => ({ doc: d, result: view(d ?? fresh(uid, now), now) }))
  return result
}
/** Holds `n` images of quota under an idempotency key. */
export async function reserve(store, uid, idem, n, now = Date.now()) {
  return (await store.txn(key(uid, now), (d0) => {
    const d = d0 ?? fresh(uid, now); const job = d.jobs[idem]
    if (job && job.state !== 'RESERVED') return { doc: d, result: { ok: false, code: 'already-processed', charged: job.charged, status: view(d, now) } }
    if (job && job.at + RESERVATION_MS > now) return { doc: d, result: { ok: false, code: 'in-progress', status: view(d, now) } }
    if (d.limit - d.used - active(d, now) < n) return { doc: d, result: { ok: false, code: 'quota-exhausted', status: view(d, now) } }
    d.jobs[idem] = { n, state: 'RESERVED', at: now, charged: 0 }
    const ids = Object.keys(d.jobs); if (ids.length > MAX_JOBS) for (const id of ids.sort((a, b) => d.jobs[a].at - d.jobs[b].at).slice(0, ids.length - MAX_JOBS)) delete d.jobs[id]
    return { doc: d, result: { ok: true, status: view(d, now) } }
  })).result
}
/** Settles a reservation: charges `generated` images (never more than reserved), releases the rest. Safe to call twice. */
export async function finish(store, uid, idem, generated, now = Date.now()) {
  return (await store.txn(key(uid, now), (d) => {
    if (!d || !d.jobs[idem]) return { doc: d, result: { ok: false, charged: 0 } }
    const j = d.jobs[idem]
    if (j.state !== 'RESERVED') return { doc: d, result: { ok: true, charged: j.charged, status: view(d, now) } }
    const c = Math.max(0, Math.min(j.n, Math.floor(generated))); d.used += c; j.state = c > 0 ? 'COMPLETED' : 'FAILED'; j.charged = c
    return { doc: d, result: { ok: true, charged: c, status: view(d, now) } }
  })).result
}

// ---- stores -----------------------------------------------------------------------------------------------------
/** In memory: for local development and tests only. It is lost on restart and not shared between instances, so it is never used in production. */
export function memoryStore() {
  const docs = new Map(); const tails = new Map()
  return {
    kind: 'memory-dev',
    async txn(path, fn) {
      const prev = tails.get(path) ?? Promise.resolve()
      const run = prev.then(() => { const cur = docs.has(path) ? structuredClone(docs.get(path)) : null; const { doc, result } = fn(cur); if (doc) docs.set(path, structuredClone(doc)); return { result } })
      tails.set(path, run.catch(() => {})); return run
    },
  }
}

const toFs = (v) => v === null || v === undefined ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(toFs) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } }
const fromFs = (f) => 'stringValue' in f ? f.stringValue : 'integerValue' in f ? Number(f.integerValue) : 'doubleValue' in f ? f.doubleValue : 'booleanValue' in f ? f.booleanValue : 'nullValue' in f ? null
  : 'arrayValue' in f ? (f.arrayValue.values ?? []).map(fromFs) : 'mapValue' in f ? Object.fromEntries(Object.entries(f.mapValue.fields ?? {}).map(([k, x]) => [k, fromFs(x)])) : null
export const firestoreCodec = { toFs, fromFs }

/** Firestore through its REST API with a service account (env FIREBASE_SERVICE_ACCOUNT, the JSON key). This is the production store. */
export function firestoreStore(account, project, fetchFn = fetch) {
  let token = { v: '', until: 0 }
  const root = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`
  async function bearer(now = Date.now()) {
    if (token.until > now + 60_000) return token.v
    const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'); const iat = Math.floor(now / 1000)
    const unsigned = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })}`
    const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url')}`
    const r = await fetchFn('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) })
    if (!r.ok) throw new Error('quota-store-auth')
    const j = await r.json(); token = { v: j.access_token, until: now + (Number(j.expires_in) || 3600) * 1000 }; return token.v
  }
  const call = async (path, body) => { const r = await fetchFn(`${root}${path}`, { method: 'POST', headers: { authorization: `Bearer ${await bearer()}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return r }
  return {
    kind: 'firestore',
    async txn(path, fn) {
      const name = `projects/${project}/databases/(default)/documents/${path}`
      for (let attempt = 0; attempt < 5; attempt++) {
        const begin = await call(':beginTransaction', { options: { readWrite: {} } }); if (!begin.ok) throw new Error('quota-store-begin')
        const { transaction } = await begin.json()
        const got = await call(':batchGet', { documents: [name], transaction }); if (!got.ok) throw new Error('quota-store-read')
        const [row] = await got.json(); const found = row?.found
        const cur = found ? fromFs({ mapValue: { fields: found.fields } }) : null
        const before = JSON.stringify(cur)
        const { doc, result } = fn(cur)
        if (!doc || JSON.stringify(doc) === before) { await call(':rollback', { transaction }); return { result } }
        const commit = await call(':commit', { transaction, writes: [{ update: { name, fields: toFs(doc).mapValue.fields }, currentDocument: found ? { updateTime: found.updateTime } : { exists: false } }] })
        if (commit.ok) return { result }
        if (commit.status !== 409 && commit.status !== 400) throw new Error('quota-store-write')   // 409 / ABORTED: someone else changed it: try again
        await new Promise((r) => setTimeout(r, 40 * (attempt + 1) + Math.random() * 40))
      }
      throw new Error('quota-store-busy')
    },
  }
}

let shared = null
/** The store for this deployment, or null when none is safe to use (production without a service account). */
export function chooseStore(env = process.env) {
  if (shared) return shared
  const raw = env.FIREBASE_SERVICE_ACCOUNT
  if (raw) { try { const acc = JSON.parse(raw); const project = env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || acc.project_id; if (acc.client_email && acc.private_key && project) return (shared = firestoreStore(acc, project)) } catch { /* invalid JSON: treated as not configured */ } }
  if (!env.VERCEL && env.NODE_ENV !== 'production') return (shared = memoryStore())
  return null
}
