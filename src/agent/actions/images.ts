import { z } from 'zod'
import { patchContext } from '../context'
import type { GenRequest } from '@/imageStudio/generate'
import { startJob } from '@/imageStudio/jobs'
import { useStudio } from '@/imageStudio/store'
import { defineAction, ok, type ActionResult } from './types'

const schema = z.object({
  prompt: z.string().min(3).max(1000), negative: z.string().max(500).optional(), style: z.string().max(30).optional(),
  ratio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).default('1:1'), size: z.enum(['standard', 'hd']).default('standard'), count: z.number().int().min(1).max(4).default(1),
  access: z.enum(['free', 'personal']).optional(),
})
type P = z.infer<typeof schema>

/** Starts the job and answers at once: the chat card shows the picture arriving, or the real reason it did not. */
async function make(p: P, paidConfirmed: boolean): Promise<ActionResult> {
  const req: GenRequest = { prompt: p.prompt, negative: p.negative, style: p.style, ratio: p.ratio, size: p.size, count: p.count }
  const id = startJob(req, { access: p.access, confirmPaid: async () => paidConfirmed })
  await patchContext({ lastImage: { req, at: Date.now(), id } })
  return ok('Creating your image…', { data: { jobId: id }, card: { kind: 'imagejob', title: 'Image creation', link: `job:${id}`, tone: 'info' } })
}
const verify = (_: P, r: ActionResult) => !r.ok || typeof (r.data as { jobId?: string } | undefined)?.jobId === 'string'

export const generateImage = defineAction({
  name: 'generateImage', group: 'application', risk: 'normal', description: 'Generate a picture from a description with the Hobbay free plan or the person’s own connected API (no paid model).', schema, verify, run: (p) => make(p, false),
})
/** A model on the person's own account that the provider may bill: always asks first and names the provider and model. */
export const generateImagePaid = defineAction({
  name: 'generateImagePaid', group: 'application', risk: 'high', description: 'Generate a picture with a model that may be billed to the person’s own provider account (always asks first).', schema, verify,
  confirmText: () => { const s = useStudio.getState(); const m = s.catalog?.models.find((x) => x.id === s.prefs.personalModel); const prov = s.catalog?.providers.find((x) => x.id === m?.provider)?.label ?? 'your provider'; return `Make this image with ${m?.label ?? 'your chosen model'} on your own ${prov} account? Your provider may bill it, and Hobbay doesn’t control that charge.` },
  run: (p) => make(p, true),
})
export const IMAGE_ACTIONS = [generateImage, generateImagePaid]
