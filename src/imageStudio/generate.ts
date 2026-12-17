/**
 * One image request, start to finish: pick the access (free / personal / automatic), check what is left, call the provider through the server,
 * check the pictures are real, save them, and report. Every status line below is a step that really happens here.
 * Nothing is charged by this file: the server charges only for pictures it actually produced.
 */
import { useAuth } from '@/lib/auth'
import { generateImages, StudioError, type GenerateReply, type ModelInfo, type Quota } from './api'
import { addCreation, addHistory, applyRetention, type Access, type Creation } from './gallery'
import { useStudio } from './store'

export interface GenRequest { prompt: string; negative?: string; style?: string; ratio: string; size: 'standard' | 'hd'; count: number; modelId?: string }
export interface Made { id: string; blob: Blob; creation: Creation; saved: boolean }
export type Outcome =
  | { state: 'done'; made: Made[]; access: Access; model: ModelInfo; charged: number; quota?: Quota; partial?: string; width: number; height: number }
  | { state: 'failed'; code: string; message: string; charged: number }
  | { state: 'cancelled' }
  /** Automatic mode: the free images can't cover this request. The person must choose; nothing was spent. */
  | { state: 'needs-choice'; reason: string; personalReady: boolean }
export interface Hooks {
  onStatus?: (s: string) => void
  /** Asked before any model that may bill the person's own provider account. */
  confirmPaid?: (model: ModelInfo, providerLabel: string) => Promise<boolean>
  /** Force a path (used when the person answers "use my own API instead"). */
  access?: Access
  /** Checks a picture really decodes. Replaceable in tests. */
  verify?: (blob: Blob) => Promise<{ width: number; height: number }>
  uid?: string
  signal?: AbortSignal
}

export const sharedModel = (models: ModelInfo[]) => models.find((m) => m.shared)
const b64ToBlob = (b64: string, mime: string) => { const bin = atob(b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: mime }) }
export async function verifyPicture(blob: Blob): Promise<{ width: number; height: number }> {
  const bmp = await createImageBitmap(blob); const r = { width: bmp.width, height: bmp.height }; bmp.close?.()
  if (!(r.width > 0 && r.height > 0)) throw new Error('empty')
  return r
}
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

/** What this model can't do with the request, in words ("" when it can). */
export function unsupported(m: ModelInfo, r: GenRequest): string {
  if (!m.ratios.includes(r.ratio)) return `${m.label} can’t make ${r.ratio} pictures (it offers ${m.ratios.join(', ')}).`
  if (!m.sizes.includes(r.size)) return `${m.label} doesn’t offer that resolution.`
  if (r.negative?.trim() && !m.negative) return `${m.label} doesn’t support a negative prompt.`
  if (r.count > m.maxImages) return `${m.label} makes up to ${m.maxImages} pictures at a time.`
  return ''
}

export async function runGeneration(req: GenRequest, hooks: Hooks = {}): Promise<Outcome> {
  const say = hooks.onStatus ?? (() => {}); const st = useStudio.getState(); const { prefs, catalog } = st
  const uid = hooks.uid ?? useAuth.getState().user?.uid ?? 'local'
  say('Understanding your image idea…'); say('Preparing your image prompt…')
  if (!catalog) { await st.loadCatalog(); if (!useStudio.getState().catalog) return { state: 'failed', code: 'network', message: useStudio.getState().catalogError || 'The image service could not be reached.', charged: 0 } }
  const models = useStudio.getState().catalog!.models
  const personalReady = useStudio.getState().connection.status === 'connected' && !!useStudio.getState().token
  const want: Access | 'auto' = hooks.access ?? (prefs.mode === 'free' ? 'free' : prefs.mode === 'personal' ? 'personal' : 'auto')

  say('Selecting the image model…')
  let access: Access = want === 'personal' ? 'personal' : 'free'
  if (want === 'auto' || (want === 'free')) {
    const shared = sharedModel(models); if (!shared) return { state: 'failed', code: 'unsupported-model', message: 'The free plan has no model available right now.', charged: 0 }
    say('Checking your free quota…'); await useStudio.getState().refreshQuota()
    const q = useStudio.getState().quota
    if (!q) {
      if (want === 'auto' && personalReady) return { state: 'needs-choice', reason: useStudio.getState().quotaError || 'The free allowance can’t be checked right now.', personalReady }
      return { state: 'failed', code: 'quota-unavailable', message: useStudio.getState().quotaError || 'Your free allowance could not be checked.', charged: 0 }
    }
    if (q.remaining < req.count) {
      const why = q.remaining === 0 ? 'You have used today’s free images.' : `Only ${q.remaining} free image${q.remaining === 1 ? '' : 's'} left today, and you asked for ${req.count}.`
      if (want === 'auto') return { state: 'needs-choice', reason: why, personalReady }
      return { state: 'failed', code: 'quota-exhausted', message: why, charged: 0 }
    }
    access = 'free'
  }
  const model = access === 'free' ? sharedModel(models)! : models.find((m) => m.id === (req.modelId ?? prefs.personalModel))
  if (!model) return { state: 'failed', code: 'unsupported-model', message: 'That model isn’t available. Choose another one in Settings → Image generation settings.', charged: 0 }
  if (access === 'personal' && !personalReady) return { state: 'failed', code: 'invalid-key', message: 'Connect your own API key first (Settings → Image generation).', charged: 0 }
  const problem = unsupported(model, req); if (problem) return { state: 'failed', code: 'unsupported-option', message: problem, charged: 0 }
  if (access === 'personal' && model.paid) {
    const label = catalog?.providers.find((p) => p.id === model.provider)?.label ?? model.provider
    if (!(await (hooks.confirmPaid?.(model, label) ?? Promise.resolve(false)))) return { state: 'cancelled' }
  }

  const key = newId().replace(/[^A-Za-z0-9_-]/g, '')
  const body = { mode: access, modelId: model.id, prompt: req.prompt, negative: req.negative?.trim() || undefined, style: req.style || undefined, ratio: req.ratio, size: req.size, count: req.count, key, ...(access === 'personal' ? { personal: { provider: model.provider, accountId: prefs.accountId.trim(), token: useStudio.getState().token } } : {}) }
  const history = (h: Partial<Parameters<typeof addHistory>[0]>) => addHistory({ id: key, uid, at: Date.now(), prompt: req.prompt, model: model.label, access, requested: req.count, generated: 0, charged: 0, status: 'FAILED', ...h }).catch(() => {})

  say('Generating your image…')
  let reply: GenerateReply
  try {
    try { reply = await generateImages(body, hooks.signal) }
    catch (e) { if (e instanceof StudioError && e.code === 'network' && !hooks.signal?.aborted) reply = await generateImages(body, hooks.signal); else throw e }   // same request id: if the first try did go through, the server says so and charges nothing more
  } catch (e) {
    const err = e instanceof StudioError ? e : new StudioError('failed', 'Image generation failed.')
    if (err.code === 'cancelled') return { state: 'cancelled' }
    await history({ error: err.code })
    if (err.extra.quota) useStudio.setState({ quota: err.extra.quota })
    const message = err.code === 'already-processed' ? 'That request had already been handled, so nothing more was charged. If no picture appeared, try again.' : err.message
    return { state: 'failed', code: err.code, message, charged: err.extra.charged ?? 0 }
  }
  if (reply.quota) useStudio.setState({ quota: reply.quota })

  say('Processing the result…')
  const verify = hooks.verify ?? verifyPicture; const made: Made[] = []
  let dims = { width: reply.width, height: reply.height }
  for (const img of reply.images) {
    const blob = b64ToBlob(img.base64, img.mime)
    say('Verifying the generated image…')
    try { dims = await verify(blob) } catch { continue }   // a picture that does not open is not shown or saved
    const creation: Creation = { id: newId(), uid, blob, prompt: req.prompt, negative: req.negative?.trim() || undefined, style: req.style || undefined, ratio: req.ratio, size: req.size, width: dims.width, height: dims.height, model: reply.model, modelId: model.id, access, at: Date.now() }
    let saved = false
    if (prefs.autosave) { say('Saving your creation…'); try { await addCreation(creation); saved = true } catch { /* storage full or blocked: the picture is still shown and can be downloaded */ } }
    made.push({ id: creation.id, blob, creation, saved })
  }
  await applyRetention(uid, prefs.retention).catch(() => {})
  await history({ generated: made.length, charged: reply.charged, status: made.length ? 'COMPLETED' : 'FAILED', error: made.length ? undefined : 'invalid-image' })
  if (!made.length) return { state: 'failed', code: 'invalid-image', message: 'The provider’s answer wasn’t a valid picture, so it was not shown.', charged: reply.charged }
  return { state: 'done', made, access, model, charged: reply.charged, quota: reply.quota, partial: reply.error?.message ?? (made.length < reply.images.length ? 'Some pictures could not be opened.' : undefined), width: dims.width, height: dims.height }
}

/** None of the models Hobbay uses can edit an existing picture (they only create from text). Chat says so instead of pretending. */
export const SUPPORTS_IMAGE_EDITING = false
