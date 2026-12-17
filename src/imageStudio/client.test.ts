import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Catalog, GenerateReply, ModelInfo } from './api'

vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), getCatalog: vi.fn(), getQuota: vi.fn(), generateImages: vi.fn(), testPersonal: vi.fn() }))
import * as api from './api'
import { runGeneration, unsupported } from './generate'
import { addCreation, applyRetention, deleteCreation, getCreation, listCreations, listHistory } from './gallery'
import { useStudio } from './store'
import { parseFollowUp, parseImageRequest, planImage, ratioIn } from './chat'
import { imageFlow } from './flow'
import { patchContext } from '@/agent/context'

const M = (o: Partial<ModelInfo> & { id: string }): ModelInfo => ({ provider: 'cloudflare', label: o.id, note: '', ratios: ['1:1'], sizes: ['standard'], negative: false, paid: false, shared: false, maxImages: 4, verified: true, ...o })
const CAT: Catalog = {
  models: [M({ id: 'cf-flux-schnell', label: 'FLUX.1 schnell', shared: true }), M({ id: 'cf-phoenix', label: 'Leonardo Phoenix 1.0', ratios: ['1:1', '16:9', '9:16', '4:3', '3:4'], sizes: ['standard', 'hd'], negative: true, paid: true })],
  providers: [{ id: 'cloudflare', label: 'Cloudflare Workers AI', fields: [], help: '' }], styles: [{ id: 'anime', label: 'Anime', hint: '' }], ratios: ['1:1', '16:9'], limit: 10, shared: { providerConfigured: true, quotaStore: 'firestore' },
}
const quota = (used: number) => ({ limit: 10, used, reserved: 0, remaining: 10 - used, date: '2026-12-17', resetAt: Date.now() + 3_600_000 })
const reply = (n = 1, over: Partial<GenerateReply> = {}): GenerateReply => ({ images: Array.from({ length: n }, () => ({ mime: 'image/jpeg', base64: btoa('x'.repeat(1500)) })), requested: n, generated: n, charged: n, quota: quota(n), width: 1024, height: 1024, model: 'FLUX.1 schnell', error: null, ...over })
const verify = async () => ({ width: 1024, height: 1024 })
const REQ = { prompt: 'a calm sunset over mountains', ratio: '1:1', size: 'standard' as const, count: 1 }
const gen = vi.mocked(api.generateImages), getQ = vi.mocked(api.getQuota)

beforeEach(async () => {
  vi.clearAllMocks(); localStorage.clear()
  vi.mocked(api.getCatalog).mockResolvedValue(CAT); getQ.mockResolvedValue(quota(0))
  useStudio.setState({ catalog: CAT, quota: null, quotaError: '', token: '', connection: { status: 'none' }, prefs: { mode: 'free', provider: 'cloudflare', accountId: '', personalModel: 'cf-phoenix', retention: 'keep', autosave: true } })
  for (const c of await listCreations('u1')) await deleteCreation('u1', c.id)
})

describe('making an image', () => {
  it('free mode: checks the allowance, makes the picture with the real call, saves it, and keeps history', async () => {
    gen.mockResolvedValue(reply()); const said: string[] = []
    const o = await runGeneration(REQ, { uid: 'u1', verify, onStatus: (s) => said.push(s) })
    expect(o).toMatchObject({ state: 'done', access: 'free', charged: 1 }); expect(gen).toHaveBeenCalledOnce()
    expect(gen.mock.calls[0][0]).toMatchObject({ mode: 'free', modelId: 'cf-flux-schnell', count: 1 }); expect(gen.mock.calls[0][0].personal).toBeUndefined()
    expect(said).toEqual(['Understanding your image idea…', 'Preparing your image prompt…', 'Selecting the image model…', 'Checking your free quota…', 'Generating your image…', 'Processing the result…', 'Verifying the generated image…', 'Saving your creation…'])
    expect((await listCreations('u1'))).toHaveLength(1); expect((await listHistory('u1'))[0]).toMatchObject({ status: 'COMPLETED', charged: 1, generated: 1 }); expect(useStudio.getState().quota?.used).toBe(1)
  })
  it('nothing is saved when saving is switched off, but the picture is still returned', async () => {
    useStudio.getState().setPrefs({ autosave: false }); gen.mockResolvedValue(reply())
    const o = await runGeneration(REQ, { uid: 'u1', verify }); expect(o.state === 'done' && o.made[0].saved).toBe(false); expect(await listCreations('u1')).toHaveLength(0)
  })
  it('with no free images left it does not call the provider', async () => {
    getQ.mockResolvedValue(quota(10)); const o = await runGeneration(REQ, { uid: 'u1', verify }); expect(o).toMatchObject({ state: 'failed', code: 'quota-exhausted' }); expect(gen).not.toHaveBeenCalled()
  })
  it('asks for fewer than are left? it refuses rather than silently trimming', async () => {
    getQ.mockResolvedValue(quota(8)); const o = await runGeneration({ ...REQ, count: 3 }, { uid: 'u1', verify }); expect(o).toMatchObject({ state: 'failed', code: 'quota-exhausted' }); expect(gen).not.toHaveBeenCalled()
  })
  it('automatic mode stops and asks when the free images run out; it never switches by itself', async () => {
    useStudio.setState({ connection: { status: 'connected', account: 'Cloudflare', at: 1 }, token: 'my-key-12345' }); useStudio.getState().setPrefs({ mode: 'auto' }); getQ.mockResolvedValue(quota(10))
    const o = await runGeneration(REQ, { uid: 'u1', verify }); expect(o).toMatchObject({ state: 'needs-choice', personalReady: true }); expect(gen).not.toHaveBeenCalled()
  })
  it('a model that may be billed needs a yes first, and says which provider and model', async () => {
    useStudio.setState({ connection: { status: 'connected', account: 'Cloudflare', at: 1 }, token: 'my-key-12345' }); useStudio.getState().setPrefs({ mode: 'auto', accountId: 'a'.repeat(32) })
    const ask = vi.fn(async () => false); expect(await runGeneration(REQ, { uid: 'u1', verify, access: 'personal', confirmPaid: ask })).toEqual({ state: 'cancelled' })
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ id: 'cf-phoenix', label: 'Leonardo Phoenix 1.0' }), 'Cloudflare Workers AI'); expect(gen).not.toHaveBeenCalled()
    gen.mockResolvedValue(reply(1, { quota: undefined, charged: 0 })); const ok = await runGeneration(REQ, { uid: 'u1', verify, access: 'personal', confirmPaid: async () => true })
    expect(ok).toMatchObject({ state: 'done', access: 'personal', charged: 0 }); expect(gen.mock.calls[0][0]).toMatchObject({ mode: 'personal', personal: { provider: 'cloudflare', token: 'my-key-12345' } }); expect(getQ).not.toHaveBeenCalled()
  })
  it('personal mode needs a key that passed the connection test', async () => { useStudio.getState().setPrefs({ mode: 'personal' }); const o = await runGeneration(REQ, { uid: 'u1', verify }); expect(o).toMatchObject({ state: 'failed', code: 'invalid-key' }); expect(gen).not.toHaveBeenCalled() })
  it('does not offer what the model cannot do', async () => {
    expect(unsupported(CAT.models[0], { ...REQ, ratio: '16:9' })).toMatch(/can’t make 16:9/); expect(unsupported(CAT.models[0], { ...REQ, negative: 'x' })).toMatch(/negative/); expect(unsupported(CAT.models[1], { ...REQ, ratio: '16:9', negative: 'x' })).toBe('')
    expect(await runGeneration({ ...REQ, ratio: '16:9' }, { uid: 'u1', verify })).toMatchObject({ state: 'failed', code: 'unsupported-option' }); expect(gen).not.toHaveBeenCalled()
  })
  it('a picture that does not open is neither shown nor saved', async () => {
    gen.mockResolvedValue(reply()); const o = await runGeneration(REQ, { uid: 'u1', verify: async () => { throw new Error('bad') } }); expect(o).toMatchObject({ state: 'failed', code: 'invalid-image' }); expect(await listCreations('u1')).toHaveLength(0)
  })
  it('a dropped connection is retried once with the same request id, so it cannot be charged twice', async () => {
    gen.mockRejectedValueOnce(new api.StudioError('network', 'down')).mockResolvedValueOnce(reply()); const o = await runGeneration(REQ, { uid: 'u1', verify }); expect(o.state).toBe('done')
    expect(gen).toHaveBeenCalledTimes(2); expect(gen.mock.calls[0][0].key).toBe(gen.mock.calls[1][0].key)
    gen.mockReset(); gen.mockRejectedValue(new api.StudioError('already-processed', 'x', 409, { charged: 1 })); const again = await runGeneration(REQ, { uid: 'u1', verify }); expect(again).toMatchObject({ state: 'failed', code: 'already-processed', charged: 1 })
  })
  it('a server failure is reported with what was (not) charged', async () => {
    gen.mockRejectedValue(new api.StudioError('provider-quota', 'The provider’s quota for this account has been used up.', 429, { charged: 0 })); const o = await runGeneration(REQ, { uid: 'u1', verify })
    expect(o).toMatchObject({ state: 'failed', code: 'provider-quota', charged: 0 }); expect((await listHistory('u1'))[0]).toMatchObject({ status: 'FAILED' })
  })
})

describe('the gallery', () => {
  const pic = (uid: string, id: string, at = Date.now()) => ({ id, uid, blob: new Blob(['x'], { type: 'image/jpeg' }), prompt: 'p', ratio: '1:1', size: 'standard', width: 1, height: 1, model: 'm', modelId: 'm', access: 'free' as const, at })
  it('keeps one account’s pictures away from another', async () => {
    await addCreation(pic('u1', 'a')); await addCreation(pic('u2', 'b'))
    expect((await listCreations('u1')).map((c) => c.id)).toEqual(['a']); expect(await getCreation('u1', 'b')).toBeUndefined(); expect(await deleteCreation('u1', 'b')).toBe(false); expect(await getCreation('u2', 'b')).toBeTruthy()
    await deleteCreation('u2', 'b')
  })
  it('deleting removes only your own picture, and persists across reads', async () => { await addCreation(pic('u1', 'c')); expect(await deleteCreation('u1', 'c')).toBe(true); expect(await listCreations('u1')).toHaveLength(0) })
  it('retention removes old pictures only', async () => {
    await addCreation(pic('u1', 'old', Date.now() - 10 * 86_400_000)); await addCreation(pic('u1', 'new'))
    expect(await applyRetention('u1', '7')).toBe(1); expect((await listCreations('u1')).map((c) => c.id)).toEqual(['new']); expect(await applyRetention('u1', 'keep')).toBe(0)
  })
})

describe('the personal key', () => {
  it('lives only in memory: nothing is written to localStorage', () => {
    useStudio.getState().setToken('nvapi-super-secret-key'); useStudio.getState().setPrefs({ accountId: 'a'.repeat(32) })
    expect(JSON.stringify({ ...localStorage })).not.toContain('super-secret'); useStudio.getState().disconnect(); expect(useStudio.getState().token).toBe('')
  })
  it('shows Connected only after a real test succeeds', async () => {
    vi.mocked(api.testPersonal).mockRejectedValueOnce(new api.StudioError('invalid-key', 'The provider rejected this key.')); useStudio.getState().setToken('bad-key-123456')
    expect(await useStudio.getState().connect()).toBe(false); expect(useStudio.getState().connection).toEqual({ status: 'error', message: 'The provider rejected this key.' })
    vi.mocked(api.testPersonal).mockResolvedValueOnce({ ok: true, account: 'Cloudflare Workers AI' }); expect(await useStudio.getState().connect()).toBe(true); expect(useStudio.getState().connection).toMatchObject({ status: 'connected', account: 'Cloudflare Workers AI' })
    useStudio.getState().setToken('replacement-key-1'); expect(useStudio.getState().connection.status).toBe('none')   // replacing the key un-connects it until tested again
  })
})

describe('Bobo understands image requests', () => {
  it.each([
    ['Bobo, create a sunset wallpaper', { style: 'wallpaper', ratio: '16:9' }], ['Generate a realistic image of a futuristic city', { style: 'photorealistic' }], ['Create a 3D Hobbay logo', { style: '3d-render' }],
    ['Make an anime-style portrait', { style: 'anime' }], ['Generate a premium app icon', {}], ['draw two pictures of a happy dog in 16:9', { ratio: '16:9', count: 2 }],
  ])('"%s"', (t, want) => { const p = parseImageRequest(t as string); expect(p).toMatchObject(want as object); expect(typeof p === 'object' && p?.prompt.length).toBeGreaterThan(2) })
  it('asks what to draw when nothing is said, and leaves other requests alone', () => {
    expect(parseImageRequest('create an image')).toBe('ask'); for (const t of ['make a alarm at 7 am', 'create a task buy milk', 'generate a workflow', 'make it dark mode', 'what is the weather']) expect(parseImageRequest(t), t).toBeNull()
  })
  it('follow-ups', () => {
    expect(parseFollowUp('make it brighter')).toEqual({ change: { add: 'brighter' } }); expect(parseFollowUp('Make it square')).toEqual({ change: { ratio: '1:1' } }); expect(parseFollowUp('use a 16:9 landscape format')).toEqual({ change: { ratio: '16:9' } })
    expect(parseFollowUp('generate another one')).toEqual({ change: { again: true } }); expect(parseFollowUp('use a different background')?.change.add).toMatch(/background/); expect(parseFollowUp('use my personal API')).toEqual({ change: { personal: true } }); expect(parseFollowUp('buy milk')).toBeNull()
    expect(ratioIn('make it portrait')).toBeUndefined()
  })
  it('is honest about shapes the free model cannot make', async () => {
    const implied = await planImage({ prompt: 'sunset', style: 'wallpaper', ratio: '16:9' }); expect(implied).toMatchObject({ action: 'generateImage', params: { ratio: '1:1' } }); expect('note' in implied && implied.note).toMatch(/square pictures only|1:1 pictures only/)
    const asked = await planImage({ prompt: 'sunset', ratio: '16:9' }, { ratioExplicit: true }); expect('error' in asked && asked.error).toMatch(/can only make 1:1/)
  })
  it('a model that may be billed goes through the confirming action', async () => {
    useStudio.setState({ connection: { status: 'connected', account: 'x', at: 1 }, token: 'my-key-12345' }); useStudio.getState().setPrefs({ mode: 'personal' })
    expect(await planImage({ prompt: 'sunset', ratio: '16:9' }, { ratioExplicit: true })).toMatchObject({ action: 'generateImagePaid', params: { ratio: '16:9' } })
  })
  it('the chat flow runs the real action and remembers the picture for follow-ups', async () => {
    const exec = vi.fn(async (_a: string, _p: unknown) => ({ text: 'Here’s your image', source: 'app' as const, ok: true })); const say = (text: string) => ({ text, source: 'local' as const, ok: true })
    expect(await imageFlow('what time is it', 'chat', exec, say)).toBeNull(); expect(exec).not.toHaveBeenCalled()
    const r = await imageFlow('create a sunset wallpaper', 'chat', exec, say); expect(r?.text).toMatch(/Here’s your image/); expect(exec).toHaveBeenCalledWith('generateImage', expect.objectContaining({ style: 'wallpaper', ratio: '1:1' }), expect.anything())
    await patchContext({ lastImage: { req: { prompt: 'sunset wallpaper', ratio: '1:1', size: 'standard', count: 1 }, at: Date.now(), id: 'x' } })
    exec.mockClear(); await imageFlow('make it brighter', 'chat', exec, say); expect(exec.mock.calls[0][1]).toMatchObject({ prompt: 'sunset wallpaper, brighter' })
    exec.mockClear(); await imageFlow('generate another one', 'chat', exec, say); expect(exec.mock.calls[0][1]).toMatchObject({ prompt: 'sunset wallpaper' })
    const ask = await imageFlow('create an image', 'chat', exec, say); expect(ask?.text).toMatch(/What should the image show/); exec.mockClear()
    await imageFlow('a cosy reading room', 'chat', exec, say); expect(exec.mock.calls[0][1]).toMatchObject({ prompt: 'a cosy reading room' })
    await imageFlow('create an image', 'chat', exec, say); exec.mockClear(); expect(await imageFlow('set an alarm for 7 am', 'chat', exec, say)).toBeNull(); expect(exec).not.toHaveBeenCalled()   // a different request is not taken as the picture description
    await patchContext({ lastImage: undefined, imageAsk: undefined })
  })
})
