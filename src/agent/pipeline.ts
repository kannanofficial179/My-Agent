import { modulesForAction, moduleLabel } from '@/privacy/modules'
import { lockedOf } from '@/privacy/store'
import { ACTIONS } from './actions/registry'
import type { Outcome } from './actions/types'
import { logAction } from './storage'
import { assistantMayUse } from '@/studio/store'
import { blockedBy } from '@/commands/store'
import { during, duringAction, stopRequested, verifyStatus } from './activity'

export interface RunOptions {
  source?: 'chat' | 'workflow' | 'voice'
  /** The user explicitly confirmed this exact action. Required for high-risk actions. */
  confirmed?: boolean
}

/**
 * Parameter validation → permission/risk check → execution → independent verification → audit log.
 * A result is only `ok` when the application itself confirms the effect.
 */
export async function runAction(name: string, rawParams: unknown, opts: RunOptions = {}): Promise<Outcome> {
  const source = opts.source ?? 'chat'
  const def = ACTIONS[name]
  if (!def) return { status: 'unknown_action', message: `I don't have an action called “${name}”.` }
  if (source !== 'workflow' && stopRequested()) return { status: 'failed', message: 'Stopped before this was done.' }

  // a custom assistant only reaches what its owner switched on; automations the user built run as themselves
  if (source !== 'workflow') {
    const gate = assistantMayUse(def.group)
    if (!gate.ok) return { status: 'failed', message: `${gate.who} isn’t allowed to use ${gate.need}. Switch to Bobo, or turn it on for ${gate.who} in Settings → Assistant → My assistants.` }
  }

  if (source !== 'workflow') {
    const locked = lockedOf(modulesForAction(name))
    if (locked.length) return { status: 'failed', message: `${moduleLabel(locked[0])} is locked. Open it and unlock it first.` }
  }

  // a command the person switched off in Settings → Action Commands does not run, whichever way it was asked for
  if (source !== 'workflow') {
    const off = blockedBy(name, rawParams)
    if (off) return { status: 'failed', message: `“${off.name}” is switched off. You can turn it back on in Settings → Action Commands.` }
  }

  // health details stay in the module's own records
  const note: typeof logAction = (r) => logAction(def.private ? { ...r, params: '', message: r.ok ? 'done' : 'not done' } : r)
  const parsed = def.schema.safeParse(rawParams ?? {})
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.message).join('; ')
    await note({ action: name, risk: def.risk, ok: false, params: safe(rawParams), message: `invalid: ${msg}`, source })
    return { status: 'invalid', message: msg || 'Some details are missing or invalid.' }
  }
  const params = parsed.data

  if (def.risk === 'high' && !opts.confirmed) {
    return { status: 'needs_confirmation', action: name, params, message: def.confirmText ? def.confirmText(params) : `Do you want me to run “${name}”?` }
  }

  try {
    // an automation running in the background is not what the chat is doing, so it doesn't report
    const result = await (source === 'workflow' ? def.run(params) : duringAction(name, params, async () => def.run(params)))
    if (result.ok && def.verify) {
      const verify = def.verify
      const verified = await (source === 'workflow' ? verify(params, result) : during(verifyStatus(name, params), async () => verify(params, result), { type: `${name}:verify`, stage: 'VERIFYING', judge: (yes) => (yes ? { text: 'Confirmed the result' } : { error: 'It could not be confirmed' }) }))
      if (!verified) {
        await note({ action: name, risk: def.risk, ok: false, params: safe(params), message: 'verification failed', source })
        return { status: 'failed', message: `I tried to ${def.description.toLowerCase().replace(/\.$/, '')}, but I couldn't confirm it worked.`, result }
      }
    }
    await note({ action: name, risk: def.risk, ok: result.ok, params: safe(params), message: result.message, source })
    return result.ok ? { status: 'ok', result } : { status: 'failed', message: result.message, result }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    await note({ action: name, risk: def.risk, ok: false, params: safe(params), message: `error: ${message}`, source })
    return { status: 'failed', message: `That didn't work: ${message}` }
  }
}

/** Never log note bodies or other long free text. */
function safe(p: unknown): string { try { return JSON.stringify(p, (_k, v) => (typeof v === 'string' && v.length > 80 ? `${v.slice(0, 80)}…` : v)).slice(0, 400) } catch { return '' } }
