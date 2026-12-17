// AI Image Studio. One signed-in account, one stable id. Shared mode spends Hobbay's own provider key (CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN, server only)
// against a per-account daily allowance kept in api/_quota.js. Personal mode uses a key the person sends with the request: it is used once, never stored, never logged.
import { guard } from './_guard.js'
import { bearer, verifyIdToken } from './_auth.js'
import { chooseStore, dailyLimit, finish, quotaStatus, reserve } from './_quota.js'
import { ALL_RATIOS, MODELS, PROVIDERS, ProviderError, STYLES, dimensions, generateOne, modelById, stylePrompt, testConnection } from './_imageProviders.js'

export const config = { maxDuration: 60 }
const RATIO_SET = new Set(ALL_RATIOS), STYLE_SET = new Set(STYLES.map((s) => s.id))
const publicModel = ({ model: _m, ...rest }) => rest
const sharedConfigured = (env = process.env) => !!(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN)
const ID = /^[A-Za-z0-9_-]{8,64}$/

/** Validates a generate request. Returns { error } or a clean request. */
export function parseRequest(b) {
  const prompt = typeof b.prompt === 'string' ? b.prompt.trim() : ''
  if (prompt.length < 3 || prompt.length > 1000) return { error: 'Write a prompt between 3 and 1000 characters.' }
  const model = modelById(b.modelId); if (!model) return { error: 'Choose a supported model.', code: 'unsupported-model' }
  const count = Number(b.count ?? 1); if (!Number.isInteger(count) || count < 1 || count > model.maxImages) return { error: `Choose 1 to ${model.maxImages} images.` }
  const ratio = b.ratio ?? '1:1', size = b.size ?? 'standard'
  if (!RATIO_SET.has(ratio) || !model.ratios.includes(ratio)) return { error: 'This model does not support that aspect ratio.' }
  if (!model.sizes.includes(size)) return { error: 'This model does not support that resolution.' }
  const negative = typeof b.negative === 'string' ? b.negative.trim().slice(0, 500) : ''
  if (negative && !model.negative) return { error: 'This model does not support a negative prompt.' }
  if (b.style && !STYLE_SET.has(b.style)) return { error: 'Unknown style.' }
  if (!ID.test(String(b.key ?? ''))) return { error: 'Missing request id.' }
  const mode = b.mode === 'personal' ? 'personal' : 'free'
  if (mode === 'free' && !model.shared) return { error: 'The shared free plan only offers FLUX.1 schnell. Use your own key for this model.', code: 'unsupported-model' }
  return { prompt, model, count, ratio, size, negative, style: b.style || '', key: String(b.key), mode }
}

export default async function handler(req, res, deps = {}) {
  const send = (status, body) => { res.setHeader('cache-control', 'no-store'); res.status(status).json(body) }
  const env = deps.env ?? process.env, fetchFn = deps.fetchFn ?? fetch, now = deps.now ?? Date.now()
  if (!guard(req, res, 'image', '', now)) return
  const action = String(req.query?.action ?? req.body?.action ?? '')
  const store = deps.store === undefined ? chooseStore(env) : deps.store

  if (req.method === 'GET' && action === 'catalog') {
    return send(200, { models: MODELS.map(publicModel), providers: PROVIDERS, styles: STYLES, ratios: ALL_RATIOS, limit: dailyLimit(), shared: { providerConfigured: sharedConfigured(env), quotaStore: store ? store.kind : 'missing' } })
  }
  const user = await (deps.verify ?? verifyIdToken)(bearer(req))
  if (!user) return send(401, { error: 'sign-in-required', message: 'Sign in to use Image Studio.' })
  if (!guard({ headers: { 'user-agent': String(req.headers?.['user-agent'] || ''), 'x-real-ip': `acct:${user.uid}` } }, res, 'image-account', '', now)) return

  if (req.method === 'GET' && action === 'quota') {
    if (!store) return send(503, { error: 'quota-unavailable', message: 'The free plan needs a server database that is not set up yet.' })
    try { return send(200, await quotaStatus(store, user.uid, now)) } catch { return send(503, { error: 'quota-unavailable', message: 'The free allowance could not be read right now.' }) }
  }
  if (req.method !== 'POST') return send(405, { error: 'method not allowed' })
  const b = req.body && typeof req.body === 'object' ? req.body : {}

  if (action === 'test') {
    const p = b.personal || {}; const prov = PROVIDERS.find((x) => x.id === p.provider)
    if (!prov || typeof p.token !== 'string' || p.token.length < 8 || p.token.length > 600) return send(400, { error: 'bad-request', message: 'Enter the provider and the key.' })
    try { return send(200, { ok: true, account: await testConnection(p.provider, { accountId: String(p.accountId || ''), token: p.token }, fetchFn) }) }
    catch (e) { return send(e instanceof ProviderError && e.code === 'invalid-key' ? 401 : 400, { error: e.code ?? 'failed', message: e instanceof ProviderError ? e.message : 'The connection test failed.' }) }
  }
  if (action !== 'generate') return send(400, { error: 'bad-request' })

  const q = parseRequest(b)
  if (q.error) return send(400, { error: q.code ?? 'bad-request', message: q.error })
  let creds
  if (q.mode === 'free') {
    if (!sharedConfigured(env)) return send(503, { error: 'shared-unavailable', message: 'The shared free service isn’t set up on this server yet.' })
    if (!store) return send(503, { error: 'quota-unavailable', message: 'The free plan needs a server database that is not set up yet. Use your own key meanwhile.' })
    creds = { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN }
  } else {
    const p = b.personal || {}
    if (p.provider !== q.model.provider || typeof p.token !== 'string' || p.token.length < 8 || p.token.length > 600) return send(400, { error: 'bad-request', message: 'Connect your own key for this provider first.' })
    creds = { accountId: String(p.accountId || ''), token: p.token }
  }

  let held = null
  if (q.mode === 'free') {
    try { held = await reserve(store, user.uid, q.key, q.count, now) } catch { return send(503, { error: 'quota-unavailable', message: 'The free allowance could not be checked right now. Nothing was used.' }) }
    if (!held.ok) {
      if (held.code === 'quota-exhausted') return send(429, { error: 'quota-exhausted', message: 'You have used today’s free images.', quota: held.status })
      if (held.code === 'in-progress') return send(409, { error: 'in-progress', message: 'This request is still running.', quota: held.status })
      return send(409, { error: 'already-processed', message: 'This request was already handled and will not be charged again.', charged: held.charged, quota: held.status })
    }
  }

  const [w, h] = dimensions(q.model, q.ratio, q.size); const text = stylePrompt(q.prompt, q.style)
  const one = async (i) => {   // a request that returned no picture produced nothing, so retrying it once cannot duplicate or double-charge; a timeout is never retried
    for (let attempt = 0; ; attempt++) {
      try { return await generateOne(q.model, { prompt: text, negative: q.negative, width: w, height: h, seed: Math.floor(Math.random() * 2 ** 31) + i }, creds, { personal: q.mode === 'personal', fetchFn }) }
      catch (e) { if (!(e instanceof ProviderError) || !e.retriable || attempt >= 1) throw e; await new Promise((r) => setTimeout(r, deps.backoffMs ?? 700)) }
    }
  }
  const settled = await Promise.allSettled(Array.from({ length: q.count }, (_, i) => one(i)))
  const images = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value)
  const firstErr = settled.find((s) => s.status === 'rejected')?.reason
  const error = images.length < q.count ? { code: firstErr instanceof ProviderError ? firstErr.code : 'failed', message: firstErr instanceof ProviderError ? firstErr.message : 'Image generation failed.' } : null

  let quota, charged = 0
  if (held) {
    try { const f = await finish(store, user.uid, q.key, images.length, now); charged = f.charged; quota = f.status }
    catch { return send(503, { error: 'quota-unavailable', message: 'The result could not be recorded, so it was not delivered and nothing was charged.' }) }
  }
  if (!images.length) return send(error.code === 'provider-rate' || error.code === 'provider-quota' ? 429 : error.code === 'invalid-key' || error.code === 'provider-auth' ? 401 : error.code === 'timeout' ? 504 : 502, { error: error.code, message: error.message, charged, quota })
  send(200, { images, requested: q.count, generated: images.length, charged, quota, width: w, height: h, model: q.model.label, error })
}
