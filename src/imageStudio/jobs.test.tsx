import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { Catalog, GenerateReply } from './api'

vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), getCatalog: vi.fn(), getQuota: vi.fn(), generateImages: vi.fn() }))
import * as api from './api'
import { cancelJob, rerun, startJob, useJobs } from './jobs'
import { deleteCreation, getJob, listCreations, listHistory, putJob } from './gallery'
import { useStudio } from './store'
import { useAuth } from '@/lib/auth'
import { ImageJobCard } from './ui/ImageJobCard'

const CAT: Catalog = { models: [{ id: 'cf-flux-schnell', provider: 'cloudflare', label: 'FLUX.1 schnell', note: '', ratios: ['1:1'], sizes: ['standard'], negative: false, paid: false, shared: true, maxImages: 4, verified: true }], providers: [], styles: [], ratios: ['1:1'], limit: 10, shared: { providerConfigured: true, quotaStore: 'firestore' } }
const quota = (used: number) => ({ limit: 10, used, reserved: 0, remaining: 10 - used, date: 'd', resetAt: Date.now() + 1000 })
const reply = (over: Partial<GenerateReply> = {}): GenerateReply => ({ images: [{ mime: 'image/jpeg', base64: btoa('x'.repeat(1500)) }], requested: 1, generated: 1, charged: 1, quota: quota(1), width: 1024, height: 1024, model: 'FLUX.1 schnell', error: null, ...over })
const gen = vi.mocked(api.generateImages)
const REQ = { prompt: 'a calm sunset over mountains', ratio: '1:1', size: 'standard' as const, count: 1 }
const verify = async () => ({ width: 1024, height: 1024 })
const get = (id: string) => useJobs.getState().jobs[id]
const settled = (id: string) => waitFor(() => expect(['COMPLETED', 'FAILED', 'CANCELLED']).toContain(get(id).status))
const hang = () => gen.mockImplementation((_b, signal) => new Promise((_r, rej) => signal?.addEventListener('abort', () => rej(new api.StudioError('cancelled', 'Cancelled.')))))

beforeEach(async () => {
  for (const u of ['u1', 'u2', 'local']) { for (const c of await listCreations(u)) await deleteCreation(u, c.id) }
  URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}
  cleanup(); vi.clearAllMocks(); localStorage.clear(); useJobs.setState({ jobs: {} }); useAuth.setState({ user: null })
  vi.mocked(api.getCatalog).mockResolvedValue(CAT); vi.mocked(api.getQuota).mockResolvedValue(quota(0))
  useStudio.setState({ catalog: CAT, quota: null, token: '', connection: { status: 'none' }, prefs: { mode: 'free', provider: 'cloudflare', accountId: '', personalModel: 'cf-flux-schnell', retention: 'keep', autosave: true } })
})

describe('an image job in the chat', () => {
  it('exists immediately (so the card can show), runs the real call, and is stored when done', async () => {
    let finish!: (r: GenerateReply) => void; gen.mockImplementation(() => new Promise((r) => { finish = r }))
    const id = startJob(REQ, { verify }, 'u1'); expect(['QUEUED', 'PROCESSING']).toContain(get(id).status)
    await waitFor(() => expect(get(id).statusText).toBe('Generating your image…')); expect(get(id).status).toBe('PROCESSING')
    finish(reply()); await settled(id)
    expect(get(id)).toMatchObject({ status: 'COMPLETED', provider: 'cloudflare', model: 'FLUX.1 schnell', charged: 1, remaining: 9, width: 1024 }); expect(get(id).creationIds).toHaveLength(1)
    expect(await listCreations('u1')).toHaveLength(1); expect((await listHistory('u1'))[0]).toMatchObject({ status: 'COMPLETED' }); expect(await getJob('u1', id)).toMatchObject({ status: 'COMPLETED', creationIds: get(id).creationIds })
  })
  it('a failure is stored with its reason, shows no picture, and Retry runs it again', async () => {
    gen.mockRejectedValueOnce(new api.StudioError('provider-unavailable', 'The image provider is unavailable right now.', 502, { charged: 0 }))
    const id = startJob(REQ, { verify }, 'u1'); await settled(id)
    expect(get(id)).toMatchObject({ status: 'FAILED', error: { code: 'provider-unavailable', charged: 0 } }); expect(get(id).creationIds).toEqual([]); expect(await listCreations('u1')).toHaveLength(0)
    gen.mockResolvedValueOnce(reply()); rerun(id, {}, { verify }); await waitFor(() => expect(get(id).status).toBe('COMPLETED')); expect(get(id).attempt).toBe(2); expect(get(id).error).toBeUndefined()
  })
  it('Cancel stops the request and leaves no picture', async () => {
    hang(); const id = startJob(REQ, { verify }, 'u1'); await waitFor(() => expect(get(id).status).toBe('PROCESSING')); await waitFor(() => expect(gen).toHaveBeenCalled()); cancelJob(id); await settled(id)
    expect(get(id).status).toBe('CANCELLED'); expect(await listCreations('u1')).toHaveLength(0)
  })
  it('a request that never answers ends as a timeout the person can retry', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      hang(); const id = startJob(REQ, { verify }, 'u1'); await vi.waitFor(() => expect(gen).toHaveBeenCalled()); await vi.advanceTimersByTimeAsync(76_000)
      await vi.waitFor(() => expect(get(id).error?.code).toBe('timeout')); expect(get(id).status).toBe('FAILED')
    } finally { vi.useRealTimers() }
  })
  it('the same request sent twice while it runs starts only one job and one provider call', async () => {
    gen.mockImplementation(() => new Promise(() => {})); const a = startJob(REQ, { verify }, 'u1'), b = startJob({ ...REQ }, { verify }, 'u1'); expect(b).toBe(a)
    await waitFor(() => expect(gen).toHaveBeenCalledTimes(1)); expect(startJob({ ...REQ, prompt: 'something else entirely' }, { verify }, 'u1')).not.toBe(a)
  })
  it('after a refresh, a job that was running shows as interrupted and a finished one comes back as it was', async () => {
    gen.mockResolvedValue(reply()); const done = startJob(REQ, { verify }, 'u1'); await settled(done)
    await putJob({ id: 'job-stuck', uid: 'u1', status: 'PROCESSING', statusText: 'Generating your image…', req: REQ, creationIds: [], createdAt: Date.now(), attempt: 1 })
    useJobs.setState({ jobs: {} }); useAuth.setState({ user: { uid: 'u1', name: 'T', email: '' } })
    await useJobs.getState().load('job-stuck'); expect(get('job-stuck')).toMatchObject({ status: 'FAILED', error: { code: 'interrupted' } })
    await useJobs.getState().load(done); expect(get(done).status).toBe('COMPLETED')
  })
  it('another account cannot load the job', async () => {
    gen.mockResolvedValue(reply()); const id = startJob(REQ, { verify }, 'u1'); await settled(id); useJobs.setState({ jobs: {} })
    useAuth.setState({ user: { uid: 'u2', name: 'O', email: '' } }); await useJobs.getState().load(id); expect(get(id)).toBeUndefined()
  })
})

describe('the card', () => {
  it('shows the placeholder and the real status while running, then the real picture with its actions', async () => {
    let finish!: (r: GenerateReply) => void; gen.mockImplementation(() => new Promise((r) => { finish = r }))
    const id = startJob(REQ, { verify }, 'local'); render(<ImageJobCard jobId={id} />)
    await screen.findByText('Image creation'); await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Generating your image…')); expect(screen.getByRole('button', { name: /Cancel/ })).toBeTruthy(); expect(screen.queryByText(/\d%/)).toBeNull()
    await act(async () => finish(reply())); const img = await screen.findByRole('img', { name: REQ.prompt })
    for (const n of ['Download', 'Regenerate', 'Edit prompt', 'Share']) expect(screen.getByRole('button', { name: new RegExp(n) })).toBeTruthy(); expect(img.getAttribute('width')).toBe('1024'); expect(screen.getByText(/saved to My Creations/)).toBeTruthy()
  })
  it('shows the error inside the same card with Retry, and never a picture', async () => {
    gen.mockRejectedValue(new api.StudioError('provider-quota', 'The provider’s quota for this account has been used up.', 429, { charged: 0 }))
    const id = startJob(REQ, { verify }, 'local'); render(<ImageJobCard jobId={id} />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/quota for this account/); expect(screen.getByRole('button', { name: /Retry/ })).toBeTruthy(); expect(screen.queryByRole('img')).toBeNull(); expect(screen.getByText(/Nothing was counted/)).toBeTruthy()
  })
})
