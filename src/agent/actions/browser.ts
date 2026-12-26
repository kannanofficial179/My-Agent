/** Lets the AI provider hand a job to the browser. It works under the browser's own safety state and page-reading permission. */
import { z } from 'zod'
import { defineAction, fail, ok } from './types'

export const browseWeb = defineAction({
  name: 'browseWeb', group: 'research', risk: 'low', description: 'Open, search, read and compare public websites in Hobbay’s browser, step by step. With the live browser turned on it can also press buttons, type, choose and fill in forms, and it asks the person before anything that buys, books, sends or deletes; without it, it can only open and read. It never signs in. Give the whole task in the person’s own words.',
  schema: z.object({ task: z.string().min(3).max(500) }),
  async run(p) { const { runBrowser } = await import('@/browser/bobo/flow'); const r = await runBrowser(p.task); return r.ok ? ok(r.text) : fail(r.text) },
})
export const BROWSER_ACTIONS = [browseWeb]
