import { create } from 'zustand'
import { getSettingsRaw, saveSettingsRaw } from '@/db/db'
import { commands, commandById, type CommandDef } from './catalog'
import { findConflicts, normalize, type Config, type Override } from './match'

const KEY = 'actionCommands'
const VERSION = 1
export const MAX_PHRASE = 60

export type Change =
  | { ok: true }
  | { ok: false; reason: 'invalid'; message: string }
  | { ok: false; reason: 'conflict'; message: string; with: { id: string; name: string; phrase: string; replaceable: boolean } }

interface State {
  loaded: boolean
  cfg: Config
  load(): Promise<void>
  setPrimary(id: string, phrase: string | null, opts?: { replace?: boolean }): Promise<Change>
  addAlt(id: string, phrase: string, opts?: { replace?: boolean }): Promise<Change>
  removeAlt(id: string, phrase: string): Promise<void>
  setEnabled(id: string, on: boolean): Promise<void>
  resetOne(id: string): Promise<void>
  resetAll(): Promise<void>
}

const blank = (): Override => ({ alts: [], enabled: true })
/** An override equal to the default carries no information; drop it so the saved list only holds real customisations. */
const isDefault = (o: Override) => !o.primary && !o.alts.length && o.enabled

function check(phrase: string): string | null {
  const n = normalize(phrase)
  if (n.length < 2) return 'Use at least two letters.'
  if (phrase.trim().length > MAX_PHRASE) return `Keep it under ${MAX_PHRASE} characters.`
  if (/https?:|www\./i.test(phrase)) return 'A trigger phrase cannot be a web address.'
  return null
}

export const useCommands = create<State>((set, get) => {
  const persist = async () => {
    const cfg = Object.fromEntries(Object.entries(get().cfg).filter(([, o]) => !isDefault(o)))
    try { await saveSettingsRaw({ [KEY]: { v: VERSION, cfg } }) } catch { /* kept in memory for this visit */ }
  }
  const touch = (id: string, f: (o: Override) => void) => {
    const o = { ...blank(), ...get().cfg[id], alts: [...(get().cfg[id]?.alts ?? [])] }
    f(o); o.modifiedAt = Date.now()
    set({ cfg: { ...get().cfg, [id]: o } })
  }
  /** Look for another command already using `phrase`. Returns it, unless `replace` was agreed to and it can be taken from them. */
  const clash = (id: string, phrase: string, replace?: boolean): Change | null => {
    const { same } = findConflicts(phrase, commands(), get().cfg, id)
    if (!same.length) return null
    const c = same[0]
    const replaceable = c.custom
    if (replace && same.every((s) => s.custom)) {
      for (const s of same) touch(s.def.id, (o) => { if (o.primary && normalize(o.primary) === normalize(phrase)) o.primary = undefined; o.alts = o.alts.filter((a) => normalize(a) !== normalize(phrase)) })
      return null
    }
    return { ok: false, reason: 'conflict', message: `“${c.phrase}” already starts “${c.def.name}”.`, with: { id: c.def.id, name: c.def.name, phrase: c.phrase, replaceable } }
  }
  return {
    loaded: false, cfg: {},
    async load() {
      if (get().loaded) return
      let stored: { v?: number; cfg?: Config } = {}
      try { stored = ((await getSettingsRaw())[KEY] as typeof stored) ?? {} } catch { /* first run */ }
      // keyed by stable ids: ids of commands that no longer exist are kept (they come back if the command does), new commands simply have no entry
      const cfg: Config = {}
      for (const [id, o] of Object.entries(stored.cfg ?? {})) {
        if (!o || typeof o !== 'object') continue
        cfg[id] = { primary: typeof o.primary === 'string' && o.primary.trim() ? o.primary : undefined, alts: Array.isArray(o.alts) ? o.alts.filter((a) => typeof a === 'string' && a.trim()) : [], enabled: o.enabled !== false, modifiedAt: o.modifiedAt }
      }
      set({ cfg, loaded: true })
    },
    async setPrimary(id, phrase, opts) {
      if (!commandById(id)) return { ok: false, reason: 'invalid', message: 'That action does not exist.' }
      if (phrase === null || !phrase.trim()) { touch(id, (o) => { o.primary = undefined }); await persist(); return { ok: true } }
      const bad = check(phrase); if (bad) return { ok: false, reason: 'invalid', message: bad }
      const c = clash(id, phrase, opts?.replace); if (c) return c
      touch(id, (o) => { o.primary = phrase.trim().replace(/\s+/g, ' '); o.alts = o.alts.filter((a) => normalize(a) !== normalize(phrase)) })
      await persist(); return { ok: true }
    },
    async addAlt(id, phrase, opts) {
      const def = commandById(id)
      if (!def) return { ok: false, reason: 'invalid', message: 'That action does not exist.' }
      const bad = check(phrase); if (bad) return { ok: false, reason: 'invalid', message: bad }
      const mine = [get().cfg[id]?.primary ?? def.default, ...(get().cfg[id]?.alts ?? [])]
      if (mine.some((m) => normalize(m) === normalize(phrase))) return { ok: false, reason: 'invalid', message: 'This action already has that phrase.' }
      const c = clash(id, phrase, opts?.replace); if (c) return c
      touch(id, (o) => { o.alts.push(phrase.trim().replace(/\s+/g, ' ')) })
      await persist(); return { ok: true }
    },
    async removeAlt(id, phrase) { touch(id, (o) => { o.alts = o.alts.filter((a) => a !== phrase) }); await persist() },
    async setEnabled(id, on) { touch(id, (o) => { o.enabled = on }); await persist() },
    async resetOne(id) { const { [id]: _drop, ...rest } = get().cfg; void _drop; set({ cfg: rest }); await persist() },
    async resetAll() { set({ cfg: {} }); await persist() },
  }
})

/** Is this command switched off? */
export const isEnabled = (cfg: Config, id: string) => cfg[id]?.enabled !== false

/** Called by the action runner: is a registry call blocked because the command standing for it is switched off? */
export function blockedBy(action: string, params: unknown): CommandDef | null {
  const cfg = useCommands.getState().cfg
  const p = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>
  for (const def of commands()) {
    if (isEnabled(cfg, def.id)) continue
    if (def.blocks.some((b) => b.action === action && (!b.match || b.match(p)))) return def
  }
  return null
}
