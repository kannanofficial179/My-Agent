/** Lets the AI provider hand a job to the browser agent. It can only use a session the person already turned on; it can never turn one on. */
import { z } from 'zod'
import { defineAction, fail, ok } from './types'

export const browseWeb = defineAction({
  name: 'browseWeb', group: 'research', risk: 'low', description: 'Carry out a task on real websites in the person’s Chrome, step by step (find, compare, read, fill in, navigate). Only works while Chromium Access is connected. Give the whole task in the person’s own words.',
  schema: z.object({ task: z.string().min(3).max(500) }),
  async run(p) {
    const [{ enabled, loadAccess }, { runBrowser }] = await Promise.all([import('@/control/browser/access'), import('@/control/browser/flow')])
    await loadAccess()
    if (!enabled()) return fail('Chrome is not connected, so I did not open anything. You can connect it in Settings → Chromium Control.')
    const r = await runBrowser(p.task, { via: 'chrome' })
    return r.ok ? ok(r.text) : fail(r.text)
  },
})
export const BROWSER_ACTIONS = [browseWeb]
