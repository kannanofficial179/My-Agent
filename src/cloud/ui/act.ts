/** What the buttons do: each asks first where something could be lost, and says plainly when it didn't work. */
import { askConfirm, askText } from '@/components/Dialogs'
import { useApp } from '@/store/app'
import { download, fetchFile } from '../downloads'
import { explain } from '../fb'
import { bytes, plural } from '../logic'
import * as ops from '../ops'
import type { CloudFile, CloudFolder } from '../types'

const note = (title: string, kind: 'success' | 'info' | 'error' = 'success', body?: string) => useApp.getState().notify({ title, body, kind: kind === 'error' ? 'warn' : kind })
async function attempt<T>(run: () => Promise<T>, what: string): Promise<T | undefined> { try { return await run() } catch (e) { note(what, 'error', explain(e)); return undefined } }
const named = (l: CloudFile[]) => (l.length === 1 ? `“${l[0].name}”` : plural(l.length, 'file'))
const OK = Symbol('ok')

export const act = {
  favourite: (l: CloudFile[]) => attempt(() => ops.setFavourite(l, !l.every((f) => f.favourite)), 'Favourite not changed'),
  async trash(l: CloudFile[]): Promise<boolean> {
    if (!l.length || !await askConfirm(`Move ${named(l)} to Trash?`, { body: 'You can put it back from Trash. It keeps using storage until you delete it there.', yes: 'Move to Trash', danger: true })) return false
    if (await attempt(async () => { await ops.toTrash(l); return OK }, 'Not moved to Trash') !== OK) return false
    note(`Moved ${named(l)} to Trash`); return true
  },
  restore: (l: CloudFile[]) => attempt(async () => { await ops.restore(l); note(`Put back ${named(l)}`) }, 'Not put back'),
  async erase(l: CloudFile[]): Promise<boolean> {
    if (!l.length || !await askConfirm(`Delete ${named(l)} forever?`, { body: `This frees ${bytes(l.reduce((n, f) => n + f.size, 0))}. It is deleted from all your devices and can’t be undone.`, yes: 'Delete forever', danger: true })) return false
    const r = await attempt(() => ops.deleteForever(l), 'Not deleted'); if (!r) return false
    if (r.failed) note(`${plural(r.failed, 'file')} couldn’t be deleted`, 'error', 'Check your connection and try again.'); else note(`Deleted ${named(l)}`)
    return !r.failed
  },
  async rename(f: CloudFile) { const n = await askText('Rename file', { body: f.name, yes: 'Rename', placeholder: 'New name' }); if (n) await attempt(async () => { const got = await ops.renameFile(f, n); note(`Renamed to “${got}”`) }, 'Not renamed') },
  download: (l: CloudFile[]) => attempt(() => download(l), 'The download couldn’t start'),
  async share(f: CloudFile) {
    if (f.size > 100 * 1024 * 1024) return note('Too large to share from here', 'error', 'Download it first, then share it from your device.')
    await attempt(async () => {
      const parts: BlobPart[] = []
      try { await fetchFile(f, AbortSignal.timeout(60_000), (b) => { parts.push(b as BlobPart) }) } catch (e) { throw e instanceof TypeError ? new Error('This browser couldn’t read the file here. Download it first, then share it.') : e }
      const file = new File(parts, f.name, { type: f.mime }); if (!navigator.canShare?.({ files: [file] })) throw new Error('This device can’t share this type of file. Download it first.')
      try { await navigator.share({ files: [file], title: f.name }) } catch (e) { if ((e as Error).name === 'NotAllowedError') throw new Error('The browser wants another tap. Press Share again.'); if ((e as Error).name !== 'AbortError') throw e }
    }, 'Not shared')
  },
  move: (l: CloudFile[], to: string | null, name: string) => attempt(async () => { await ops.moveTo(l, to); note(`Moved ${named(l)} to ${name}`) }, 'Not moved'),
  addTo: (l: CloudFile[], a: CloudFolder) => attempt(async () => { await ops.addToAlbum(l, a.id); note(`Added ${named(l)} to “${a.name}”`) }, 'Not added'),
  takeOut: (l: CloudFile[], a: CloudFolder) => attempt(async () => { await ops.removeFromAlbum(l, a.id); note(`Removed ${named(l)} from “${a.name}”`, 'success', 'The files are still in your library.') }, 'Not removed'),
  async create(kind: 'album' | 'folder', parent: string | null = null): Promise<CloudFolder | undefined> { const n = await askText(kind === 'album' ? 'New album' : 'New folder', { yes: 'Create', placeholder: 'Name' }); return n ? attempt(() => ops.createFolder(kind, n, parent), 'Not created') : undefined },
  async renameGroup(f: CloudFolder) { const n = await askText(`Rename ${f.kind}`, { body: f.name, yes: 'Rename', placeholder: 'New name' }); if (n) await attempt(() => ops.renameFolder(f, n), 'Not renamed') },
  async removeGroup(f: CloudFolder, inside: CloudFile[]): Promise<boolean> {
    if (!await askConfirm(`Delete the ${f.kind} “${f.name}”?`, { body: inside.length ? `The ${plural(inside.length, 'file')} in it ${inside.length === 1 ? 'stays' : 'stay'} in your library.` : 'It is empty.', yes: `Delete ${f.kind}`, danger: true })) return false
    return await attempt(async () => { await ops.deleteFolder(f); return OK }, 'Not deleted') === OK
  },
}
