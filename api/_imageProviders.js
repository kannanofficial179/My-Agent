// Image providers. Each model lists only what it really accepts (checked against the provider's own model schema), so the app can show only real options.
// Verified against a live account: Cloudflare Workers AI flux-1-schnell, lucid-origin and phoenix-1.0 (see the audit report). NVIDIA is written from its
// documentation and has NOT been run here (no key available).
const RATIOS = { '1:1': [1, 1], '16:9': [16, 9], '9:16': [9, 16], '4:3': [4, 3], '3:4': [3, 4] }
export const ALL_RATIOS = Object.keys(RATIOS)

export const MODELS = [
  { id: 'cf-flux-schnell', provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell', label: 'FLUX.1 schnell', note: 'Fast. Square pictures only.', ratios: ['1:1'], sizes: ['standard'], negative: false, paid: false, shared: true, maxImages: 4, verified: true },
  { id: 'cf-lucid-origin', provider: 'cloudflare', model: '@cf/leonardo/lucid-origin', label: 'Leonardo Lucid Origin', note: 'Partner model: Cloudflare may bill your account for it.', ratios: ALL_RATIOS, sizes: ['standard', 'hd'], negative: false, paid: true, shared: false, maxImages: 4, verified: true },
  { id: 'cf-phoenix', provider: 'cloudflare', model: '@cf/leonardo/phoenix-1.0', label: 'Leonardo Phoenix 1.0', note: 'Partner model: Cloudflare may bill your account for it. Supports a negative prompt.', ratios: ALL_RATIOS, sizes: ['standard', 'hd'], negative: true, paid: true, shared: false, maxImages: 4, verified: true },
  { id: 'nv-flux-schnell', provider: 'nvidia', model: 'black-forest-labs/flux.1-schnell', label: 'FLUX.1 schnell (NVIDIA)', note: 'NVIDIA API Catalog. Not tested in this build.', ratios: ['1:1', '16:9', '9:16'], sizes: ['standard'], negative: false, paid: false, shared: false, maxImages: 4, verified: false },
]
export const PROVIDERS = [
  { id: 'cloudflare', label: 'Cloudflare Workers AI', fields: [{ id: 'accountId', label: 'Account ID' }, { id: 'token', label: 'API token (Workers AI permission)', secret: true }], help: 'Cloudflare dashboard → Workers AI → Use REST API → create an API token.' },
  { id: 'nvidia', label: 'NVIDIA API Catalog', fields: [{ id: 'token', label: 'API key (nvapi-…)', secret: true }], help: 'build.nvidia.com → pick an image model → Get API Key.' },
]
export const STYLES = [
  ['photorealistic', 'Photorealistic', 'photorealistic, natural lighting, sharp focus, high detail'], ['cinematic', 'Cinematic', 'cinematic still, dramatic lighting, film grain, shallow depth of field'],
  ['anime', 'Anime', 'anime style, clean line art, vibrant colours'], ['3d-render', '3D Render', '3D render, soft studio lighting, smooth materials, high detail'],
  ['digital-art', 'Digital Art', 'digital art, detailed, polished'], ['illustration', 'Illustration', 'hand-drawn illustration, expressive linework, rich colour'],
  ['watercolor', 'Watercolor', 'watercolor painting, soft washes, paper texture'], ['oil-painting', 'Oil Painting', 'oil painting, visible brush strokes, rich texture'],
  ['minimalist', 'Minimalist', 'minimalist composition, clean shapes, lots of negative space'], ['abstract', 'Abstract', 'abstract art, bold shapes and colour'],
  ['fantasy', 'Fantasy', 'fantasy art, magical atmosphere, epic scale'], ['product', 'Product Photography', 'product photography, studio lighting, clean background, sharp detail'],
  ['logo', 'Logo', 'logo design, simple vector style, centred, clean background'], ['poster', 'Poster', 'poster design, bold composition, striking typography-free layout'],
  ['wallpaper', 'Wallpaper', 'wallpaper, wide scenic composition, high detail'], ['architecture', 'Architecture', 'architectural photography, clean lines, balanced composition'],
  ['portrait', 'Portrait', 'portrait, expressive face, soft lighting, shallow depth of field'],
].map(([id, label, hint]) => ({ id, label, hint }))

export const modelById = (id) => MODELS.find((m) => m.id === id)
/** Pixel size for a ratio: 1024 on the long edge (1536 for "hd"). Multiples of 64 except 16:9 hd. */
export function dimensions(model, ratio, size) {
  if (model.provider === 'nvidia') return { '1:1': [1024, 1024], '16:9': [1344, 768], '9:16': [768, 1344] }[ratio]
  const [a, b] = RATIOS[ratio]; const long = size === 'hd' ? 1536 : 1024; const k = long / Math.max(a, b)
  return [Math.round((a * k) / 32) * 32, Math.round((b * k) / 32) * 32]
}
export const stylePrompt = (prompt, style) => { const s = STYLES.find((x) => x.id === style); return s ? `${prompt.trim()}, ${s.hint}` : prompt.trim() }

export class ProviderError extends Error { constructor(code, message, retriable = false) { super(message); this.code = code; this.retriable = retriable } }
/** Maps a provider answer to one of the app's error codes. */
export function classify(status, text = '', personal = false) {
  const t = String(text).toLowerCase()
  if (status === 401 || status === 403 || /authentication|invalid (api )?(key|token)|unauthor/.test(t) && status < 500) return new ProviderError(personal ? 'invalid-key' : 'provider-auth', personal ? 'The provider rejected this key. Check it and the account details, then connect again.' : 'The shared image service isn’t set up correctly right now.')
  if (/deprecated|not found|unknown model|no such model|does not exist/.test(t) || status === 404 || status === 410) return new ProviderError('unsupported-model', 'This model is no longer available from the provider. Choose another model.')
  if (/neurons|daily (free )?(allocation|limit)|quota|exceeded your|insufficient|credit/.test(t) && status !== 500) return new ProviderError('provider-quota', 'The provider’s quota for this account has been used up.')
  if (status === 429) return new ProviderError('provider-rate', 'The provider is rate limiting requests. Try again in a minute.', true)
  if (status === 400 || status === 422) return new ProviderError('bad-request', 'The provider could not use this request. Try a shorter or different prompt.')
  if (status >= 500) return new ProviderError('provider-unavailable', 'The image provider is unavailable right now.', true)
  return new ProviderError('failed', 'The image provider returned an error.')
}
/** Checks the bytes really are a picture. */
export function sniff(buf) {
  if (buf.length < 1000) return null
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'image/png'
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}
const asImage = (buf) => { const mime = sniff(buf); if (!mime) throw new ProviderError('invalid-image', 'The provider did not return a valid picture.'); return { mime, base64: buf.toString('base64') } }

async function http(url, init, timeoutMs, personal, fetchFn) {
  let res
  try { res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }) } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new ProviderError('timeout', 'The image took too long to generate.')
    throw new ProviderError('network', 'Could not reach the image provider.', true)
  }
  if (!res.ok) throw classify(res.status, await res.text().catch(() => ''), personal)
  return res
}

/** Makes ONE image. `creds` = { accountId, token }. Never logs or returns the credentials. */
export async function generateOne(model, { prompt, negative, width, height, seed }, creds, { personal = false, timeoutMs = 45_000, fetchFn = fetch } = {}) {
  if (model.provider === 'cloudflare') {
    const body = model.id === 'cf-flux-schnell' ? { prompt, steps: 4 } : { prompt, width, height, ...(model.negative && negative ? { negative_prompt: negative } : {}), ...(seed !== undefined ? { seed } : {}) }
    const res = await http(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(creds.accountId)}/ai/run/${model.model}`, { method: 'POST', headers: { authorization: `Bearer ${creds.token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs, personal, fetchFn)
    if ((res.headers.get('content-type') || '').includes('json')) { const j = await res.json(); if (j.success === false || !j.result?.image) throw new ProviderError('invalid-image', 'The provider did not return a picture.'); return asImage(Buffer.from(j.result.image, 'base64')) }
    return asImage(Buffer.from(await res.arrayBuffer()))
  }
  if (model.provider === 'nvidia') {
    const res = await http(`https://ai.api.nvidia.com/v1/genai/${model.model}`, { method: 'POST', headers: { authorization: `Bearer ${creds.token}`, accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ prompt, width, height, seed: seed ?? 0, steps: 4 }) }, timeoutMs, personal, fetchFn)
    const j = await res.json(); const a = j.artifacts?.[0]
    if (a?.finishReason === 'CONTENT_FILTERED') throw new ProviderError('filtered', 'The provider’s safety filter blocked this prompt. Try different wording.')
    if (!a?.base64) throw new ProviderError('invalid-image', 'The provider did not return a picture.')
    return asImage(Buffer.from(a.base64, 'base64'))
  }
  throw new ProviderError('unsupported-model', 'This provider is not supported.')
}

/** Proves the credentials work, without generating (and so without spending) anything. Returns a short account label. */
export async function testConnection(provider, creds, fetchFn = fetch) {
  if (provider === 'cloudflare') {
    if (!/^[a-f0-9]{32}$/i.test(creds.accountId || '')) throw new ProviderError('bad-request', 'The Account ID is a 32-character code from the Cloudflare dashboard.')
    await http(`https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/ai/models/search?task=Text-to-Image&per_page=1`, { headers: { authorization: `Bearer ${creds.token}` } }, 10_000, true, fetchFn)
    return 'Cloudflare Workers AI'
  }
  if (provider === 'nvidia') { await http('https://integrate.api.nvidia.com/v1/models', { headers: { authorization: `Bearer ${creds.token}` } }, 10_000, true, fetchFn); return 'NVIDIA API Catalog' }
  throw new ProviderError('unsupported-model', 'This provider is not supported.')
}
