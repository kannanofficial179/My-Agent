import type { Reply } from '@/agent/dialogue'
import { SUPPORTS_IMAGE_EDITING } from './generate'
import { loadContext, parseFollowUp, parseImageRequest, patchContext, planImage } from './chat'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
type Say = (text: string, extra?: Partial<Reply>) => Reply
const FRESH = 15 * 60_000
/** A message that is clearly another request, not the description of a picture. */
const COMMAND = /^(?:set|remind|add|make|create|open|play|pause|resume|stop|show|what|what's|when|how|who|why|where|delete|remove|start|call|send|search|find|turn|switch|go|take|tell|check|schedule|snooze|change|update|list)\b/i

/** Handles image requests in chat. Returns null when the message isn't about pictures. */
export async function imageFlow(text: string, source: 'chat' | 'voice', exec: Exec, say: Say): Promise<Reply | null> {
  const t = text.trim()
  const ctx = await loadContext(); const now = Date.now()

  // "What should the image show?" was asked: this message is the answer
  if (ctx.imageAsk && now - ctx.imageAsk.at < 3 * 60_000 && !/^(?:cancel|never ?mind|no|stop)$/i.test(t) && t.length >= 3 && !COMMAND.test(t)) {
    const ask = ctx.imageAsk; await patchContext({ imageAsk: undefined })
    return run({ prompt: t, style: ask.style, ratio: ask.ratio }, { ratioExplicit: !!ask.ratio }, exec, source, say)
  }
  if (ctx.imageAsk && /^(?:cancel|never ?mind|no|stop)$/i.test(t)) { await patchContext({ imageAsk: undefined }); return say('Okay, no image.') }

  const fresh = ctx.lastImage && now - ctx.lastImage.at < FRESH ? ctx.lastImage : null
  if (fresh) {
    const f = parseFollowUp(t)
    if (f) {
      const base = fresh.req
      if (f.change.personal) { if (!fresh.needsChoice) return null; return run({ ...base }, { personal: true }, exec, source, say) }
      if (f.change.ratio) return run({ ...base, ratio: f.change.ratio }, { ratioExplicit: true }, exec, source, say, 'I’ll make it again in that shape (a new picture, not a crop of the old one).')
      if (f.change.add) return run({ ...base, prompt: `${base.prompt}, ${f.change.add}` }, { ratioExplicit: true }, exec, source, say, SUPPORTS_IMAGE_EDITING ? undefined : `I can’t edit the picture I already made: the image models I use only create pictures from text. I’ll make a new one with “${f.change.add}” added to the description.`)
      return run({ ...base }, { ratioExplicit: true }, exec, source, say)   // another one: same request, a new random seed
    }
  }
  const p = parseImageRequest(t); if (!p) return null
  if (p === 'ask') { await patchContext({ imageAsk: { at: now } }); return say('What should the image show? You can also tell me a style, like anime or watercolor, and a shape, like 16:9.', { chips: ['A sunset over the sea', 'A cozy reading room'] }) }
  return run(p, { ratioExplicit: p.ratioExplicit }, exec, source, say)
}

async function run(req: { prompt: string; style?: string; ratio?: string; count?: number; negative?: string; size?: 'standard' | 'hd' }, o: { ratioExplicit?: boolean; personal?: boolean }, exec: Exec, source: 'chat' | 'voice', say: Say, lead?: string): Promise<Reply> {
  const plan = await planImage(req, o)
  if ('error' in plan) return say(plan.error!, { ok: false })
  const r = await exec(plan.action!, plan.params, { source })
  return r.ok ? { ...r, text: `${lead ? `${lead} ` : ''}${r.text}${plan.note ?? ''}` } : r
}
