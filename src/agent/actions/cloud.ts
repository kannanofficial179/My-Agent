/** Hobbay Cloud for Bobo: answers come from the library's real records, and nothing is reported as done before it is. */
import { z } from 'zod'
import { blobOf, getFile } from '@/files/storage'
import { useFiles } from '@/files/store'
import { setActivity, setPart, turnSignal } from '../activity'
import { go } from '../nav'
import { defineAction, fail, ok, type ActionResult } from './types'
import type { CloudFile } from '@/cloud/types'

const lib = () => import('@/cloud/store'), logic = () => import('@/cloud/logic')
const kind = z.enum(['photo', 'video', 'file'])
const which = z.object({ kind: kind.optional(), query: z.string().max(120).optional(), pick: z.enum(['latest', 'largest']).optional() })
async function find(p: z.infer<typeof which> & { since?: 'today' | 'week' | 'month' }): Promise<CloudFile[]> {
  const { loaded } = await lib(), { pick } = await logic(), { files } = await loaded(), d = new Date(); d.setHours(0, 0, 0, 0)
  if (p.since === 'week') d.setDate(d.getDate() - 6); if (p.since === 'month') d.setDate(1)
  return pick(files, { view: 'all', kind: p.kind ?? 'any', q: p.query, sort: p.pick === 'largest' ? 'size' : 'newest' }).filter((f) => !p.since || f.uploadedAt >= d.getTime())
}
const NAME = { photo: 'photo', video: 'video', file: 'file' }
const guard = async (run: () => Promise<ActionResult>) => { try { return await run() } catch (e) { return fail((await import('@/cloud/fb')).explain(e)) } }
const lines = async (l: CloudFile[]) => { const { bytes } = await logic(); return l.slice(0, 6).map((f, i) => `${i + 1}. ${f.name} · ${bytes(f.size)}`) }

/** Opens one file and, for a video, waits until the player itself says it is playing. */
async function openOne(f: CloudFile): Promise<ActionResult> {
  if (!await go(`/cloud?${f.kind === 'video' ? 'v=videos&' : f.kind === 'photo' ? 'v=photos&' : ''}open=${f.id}`)) return fail('I couldn’t open Cloud.')
  if (f.kind !== 'video') return ok(`Opened “${f.name}”.`)
  const { useCloudVideo } = await import('@/cloud/playing'), { clock } = await logic()
  const end = await new Promise<{ state: string; error: string }>((yes) => { const look = () => { const s = useCloudVideo.getState(); if (s.id === f.id && s.state !== 'loading') { un(); clearTimeout(t); yes(s) } }; const t = setTimeout(() => { un(); yes({ state: 'slow', error: '' }) }, 12_000), un = useCloudVideo.subscribe(look); look() })
  return end.state === 'playing' ? ok(`Playing “${f.name}”${f.position > 3 ? ` from ${clock(f.position)}, where you left it` : ''}.`) : end.state === 'error' ? fail(end.error) : ok(end.state === 'paused' ? `“${f.name}” is open. Your browser wants you to press play.` : `“${f.name}” is open and still loading.`)
}

export const CLOUD_ACTIONS = [
  defineAction({ name: 'openCloud', group: 'application', risk: 'low', description: 'Open Hobbay Cloud, optionally at photos, videos, albums, folders, favourites, recently uploaded or viewed files, storage or trash, or the photos and videos of this device (local).', schema: z.object({ view: z.enum(['all', 'photos', 'videos', 'albums', 'folders', 'favourites', 'recent', 'viewed', 'storage', 'trash', 'activity', 'local']).optional() }),
    async run(p) { return (await go(`/cloud${p.view && p.view !== 'all' ? `?v=${p.view}` : ''}`)) ? ok(p.view && p.view !== 'all' ? `Opened ${p.view === 'recent' ? 'your recent uploads' : p.view === 'viewed' ? 'what you viewed recently' : p.view === 'storage' ? 'your cloud storage' : p.view === 'trash' ? 'the cloud trash' : p.view === 'local' ? 'Local Media' : p.view === 'activity' ? 'your upload activity' : `your cloud ${p.view}`}.` : 'Opened your cloud.') : fail('I couldn’t open Cloud.') } }),
  defineAction({ name: 'findCloudFiles', group: 'application', risk: 'low', description: 'Find the person’s own files in Hobbay Cloud by name, kind, or when they were uploaded, and say how many there are.', schema: which.extend({ since: z.enum(['today', 'week', 'month']).optional() }),
    run: (p) => guard(async () => {
      const l = await find(p), what = p.kind ? NAME[p.kind] : 'file', when = { today: ' uploaded today', week: ' uploaded in the last 7 days', month: ' uploaded this month' }[p.since ?? 'x' as 'today'] ?? '', { plural } = await logic()
      if (!l.length) return fail(p.query ? `There’s no ${what} called “${p.query}”${when} in your cloud.` : `You have no ${what}s${when || ' in your cloud'} yet.`)
      if (p.query && l.length === 1) return openOne(l[0])
      await go(`/cloud?${new URLSearchParams({ v: p.kind === 'photo' ? 'photos' : p.kind === 'video' ? 'videos' : 'all', ...(p.query ? { q: p.query } : {}) })}`)
      return ok(`You have ${plural(l.length, what)}${when}${p.query ? ` matching “${p.query}”` : ''}.`, { data: { count: l.length }, card: { kind: 'cloud', title: 'Cloud', lines: await lines(l), link: '/cloud', tone: 'info' } })
    }) }),
  defineAction({ name: 'openCloudFile', group: 'application', risk: 'low', description: 'Open a photo or play a video from Hobbay Cloud: the latest, the largest, or one by name.', schema: which,
    run: (p) => guard(async () => { const l = await find(p); if (!l.length) return fail(p.query ? `There’s nothing called “${p.query}” in your cloud.` : `You have no ${p.kind ? NAME[p.kind] : 'file'}s in your cloud yet.`); if (p.query && !p.pick && l.length > 1) return ok('Which one?', { card: { kind: 'cloud', title: 'Cloud', lines: await lines(l), link: `/cloud?q=${encodeURIComponent(p.query)}`, tone: 'info' } }); return openOne(l[0]) }) }),
  defineAction({ name: 'getCloudUsage', group: 'application', risk: 'low', description: 'Say how much the person’s own files in Hobbay Cloud take up, by photos, videos and other files.', schema: z.object({}),
    run: () => guard(async () => { const { ALLOWANCE, bytes, percent, plural, usageOf } = await logic(), u = usageOf((await (await lib()).loaded()).files); if (!u.total) return ok('Your cloud is empty.'); return ok(`You’ve used ${bytes(u.total)} of ${bytes(ALLOWANCE)} (${percent(u.total)}): ${plural(u.by.photo.count, 'photo')} (${bytes(u.by.photo.size)}), ${plural(u.by.video.count, 'video')} (${bytes(u.by.video.size)}) and ${plural(u.by.file.count, 'other file')} (${bytes(u.by.file.size)})${u.trash.count ? `, plus ${bytes(u.trash.size)} in Trash` : ''}.`, { card: { kind: 'cloud', title: 'Largest files', lines: await lines(u.largest), link: '/cloud?v=storage', tone: 'info' } }) }) }),
  defineAction({ name: 'uploadToCloud', group: 'application', risk: 'normal', description: 'Upload files the person attached to this chat to their Hobbay Cloud.', schema: z.object({ fileIds: z.array(z.string()).max(50).optional() }),
    run: (p) => guard(async () => {
      const got = p.fileIds?.length ? (await Promise.all(p.fileIds.map(getFile))).filter((f) => !!f) : useFiles.getState().files.filter((f) => f.origin === 'upload').slice(-1)
      const files: File[] = []; for (const f of got) { const b = await blobOf(f); if (b) files.push(new File([b], f.name, { type: f.mime, lastModified: f.at })) }
      if (!files.length) { await go('/cloud'); return fail('I can’t see a selected file. Attach it to your message, or use the Upload button I’ve opened for you in Cloud.') }
      await (await lib()).loaded(); const up = await import('@/cloud/uploads'), { bytes, plural } = await logic(), total = files.reduce((n, f) => n + f.size, 0)
      const end = await up.uploadsEnded(up.addUploads(files), (l) => { const sent = l.reduce((n, u) => n + (u.status === 'completed' ? u.size : u.sent), 0); setActivity(`Uploading ${files.length === 1 ? files[0].name : plural(files.length, 'file')}: ${bytes(sent)} of ${bytes(total)}`, { type: 'cloud-upload', stage: 'EXECUTING', done: `Uploaded ${plural(files.length, 'file')}` }); setPart(total ? sent / total : null) }, turnSignal())
      const good = end.filter((u) => u.status === 'completed'), bad = end.find((u) => u.status === 'failed')
      if (!good.length) return fail(bad ? `“${bad.name}” wasn’t uploaded. ${bad.error}` : 'The upload was cancelled.')
      return ok(`Uploaded ${good.length === 1 ? `“${good[0].name}”` : plural(good.length, 'file')} to your cloud.${bad ? ` “${bad.name}” wasn’t uploaded. ${bad.error}` : ''}`, { data: { count: good.length }, card: { kind: 'cloud', title: 'Uploaded', lines: good.map((u) => `${u.name} · ${bytes(u.size)}`), link: '/cloud?v=recent', tone: 'ok' } })
    }) }),
  defineAction({ name: 'trashCloudFile', group: 'application', risk: 'high', description: 'Move one file in Hobbay Cloud to its Trash, by name or the latest or largest.', schema: which, confirmText: (p) => `Move ${p.query ? `“${p.query}”` : `your ${p.pick ?? 'latest'} ${p.kind ? NAME[p.kind] : 'file'}`} in Cloud to Trash? You can put it back from there.`,
    run: (p) => guard(async () => { if (!p.query && !p.pick) return fail('Tell me which file.'); const l = await find(p); if (!l.length) return fail(`There’s nothing called “${p.query}” in your cloud.`); if (p.query && !p.pick && l.length > 1) return fail(`${l.length} files match “${p.query}”. Tell me the full name.`); await (await import('@/cloud/ops')).toTrash([l[0]]); return ok(`Moved “${l[0].name}” to Trash.`) }) }),
]
