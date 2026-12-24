/** The real-Chrome backend. Every call goes through the authenticated session; there is no other way to reach the phone. */
import { activeBridge, useAccess } from './access'
import type { Backend, Snapshot } from './types'

export const chromeBackend: Backend = {
  kind: 'chrome',
  async begin(goal, signal) { await activeBridge().call('begin', { goal: goal.slice(0, 120), browser: useAccess.getState().browser }, signal) },
  async end(summary) { try { await activeBridge().call('end', { summary: summary.slice(0, 200) }) } catch { /* already gone: the phone cleared itself */ } },
  say(text) { try { activeBridge().call('say', { text: text.slice(0, 120) }).catch(() => undefined) } catch { /* not connected */ } },
  async observe(signal) { return (await activeBridge().call('observe', {}, signal)) as unknown as Snapshot },
  // an action may wait up to a minute for the person's tap
  act: (cmd, params, signal) => activeBridge().call(cmd, params, signal, 90_000),
  async ask(text, signal) { return (await activeBridge().call('ask', { text }, signal, 90_000)).allowed === true },
}
