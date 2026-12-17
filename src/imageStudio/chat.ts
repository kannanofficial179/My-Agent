/**
 * Bobo and image generation. Understands "create a sunset wallpaper", "make it brighter", "make it square", "generate another one",
 * decides which real action to run, and asks when something essential is missing. It never says an image was made: only the action's result does.
 */
import { loadContext, patchContext } from '@/agent/context'
import { useStudio } from './store'
import { sharedModel } from './generate'

export interface ImageIntent { prompt: string; style?: string; ratio?: string; count?: number; ratioExplicit?: boolean }
const VERB = /^(?:hey |ok |okay )?(?:bobo[, ]+)?(?:please )?(?:can you |could you |would you )?(?:create|generate|make|draw|design|paint|render|produce|imagine)\s+(?:me\s+)?(.+)$/i
const NOUN = /\b(images?|pictures?|photos?|wallpapers?|logos?|icons?|posters?|portraits?|illustrations?|artworks?|drawings?|paintings?|sketch(?:es)?|banners?|avatars?|backgrounds?|thumbnails?)\b/i
const NOT_IMAGE = /\b(theme|settings?|dark mode|light mode|button|font|alarm|reminder|task|note|playlist|workflow|automation|routine|calendar|event|rule|profile picture setting)\b/i
const STYLES: [RegExp, string][] = [
  [/\banime\b/, 'anime'], [/\bcinematic\b/, 'cinematic'], [/\b(photoreal\w*|realistic|photograph\w*)\b/, 'photorealistic'], [/\b3d\b/, '3d-render'], [/\bwater-?colou?r\b/, 'watercolor'], [/\boil painting\b/, 'oil-painting'],
  [/\bminimal(?:ist)?\b/, 'minimalist'], [/\babstract\b/, 'abstract'], [/\bfantasy\b/, 'fantasy'], [/\bproduct\b/, 'product'], [/\blogos?\b/, 'logo'], [/\bposters?\b/, 'poster'], [/\bwallpapers?\b/, 'wallpaper'],
  [/\barchitect\w*\b/, 'architecture'], [/\bportraits?\b/, 'portrait'], [/\bdigital art\b/, 'digital-art'], [/\billustrat\w*\b/, 'illustration'],
]
const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, a: 1, an: 1 }

export function ratioIn(t: string): string | undefined {
  if (/\b16\s?[:x]\s?9\b|\blandscape\b|\bwide\b|\bwidescreen\b/.test(t)) return '16:9'
  if (/\b9\s?[:x]\s?16\b|\bvertical\b|\bportrait (?:format|orientation|mode)\b|\bphone wallpaper\b/.test(t)) return '9:16'
  if (/\b4\s?[:x]\s?3\b/.test(t)) return '4:3'
  if (/\b3\s?[:x]\s?4\b/.test(t)) return '3:4'
  if (/\bsquare\b|\b1\s?[:x]\s?1\b/.test(t)) return '1:1'
  return undefined
}
export function parseImageRequest(textIn: string): ImageIntent | 'ask' | null {
  const text = textIn.trim().replace(/[.!?]+$/, ''); const m = VERB.exec(text); if (!m) return null
  const rest = m[1].trim(); const t = rest.toLowerCase()
  if (!NOUN.test(t) || NOT_IMAGE.test(t)) return null
  const subject = t.replace(/^(?:an?|the|some|one)\s+/, '').replace(NOUN, '').replace(/\b(of|for|with|in|a|an|the|new|nice|good|beautiful|cool|premium|please|me|my)\b/g, '').replace(/[^a-z0-9]+/g, '')
  if (subject.length < 3 && !/\b(wallpaper|logo|icon|poster|avatar)\b/.test(t)) return 'ask'
  const style = STYLES.find(([re]) => re.test(t))?.[1]
  const ratio = ratioIn(t)
  const c = /\b(\d|one|two|three|four)\s+(?:different\s+)?(?:images?|pictures?|photos?|versions?)\b/.exec(t)
  const count = c ? Math.min(4, NUM[c[1]] ?? Number(c[1])) : undefined
  return { prompt: rest.replace(/^(?:an?|the|some)\s+/i, '').trim(), style, ratio: ratio ?? (style === 'wallpaper' ? '16:9' : undefined), ratioExplicit: !!ratio, count }
}

export interface FollowUp { change: { ratio?: string; add?: string; again?: boolean; personal?: boolean } }
export function parseFollowUp(textIn: string): FollowUp | null {
  const t = textIn.toLowerCase().replace(/[’']/g, "'").replace(/[!?.,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:bobo )?(?:please )?/, '')
  if (/^(?:yes )?(?:use|go with|try) (?:my|the) (?:own |personal )?(?:api|account|key)(?: instead)?$|^(?:yes )?use (?:my )?personal api$/.test(t)) return { change: { personal: true } }
  if (/^(?:generate|make|create|give me) (?:another|one more|a new|a different)(?: one| image| picture| version)?$|^(?:another one|one more|again|regenerate|regenerate (?:it|the (?:previous|last) (?:image|picture)))$/.test(t)) return { change: { again: true } }
  const r = ratioIn(t); if (r && /^(?:make it|use|change (?:it )?to|switch to|try|do it in|in|give me)\b/.test(t)) return { change: { ratio: r } }
  const adj = /^make it ((?:much |a bit |slightly |a little )?(?:brighter|lighter|darker|warmer|cooler|sharper|softer|more [a-z ]{3,30}|less [a-z ]{3,30}|colou?rful|bolder|simpler))$/.exec(t); if (adj) return { change: { add: adj[1] } }
  if (/^(?:use|try|give it|add) (?:a )?different background$|^change the background$/.test(t)) return { change: { add: 'with a different background' } }
  return null
}
export const wantsGallery = (t: string) => /^(?:bobo[, ]+)?(?:show|open|see|view|list) (?:me )?(?:all )?(?:my )?(?:generated |ai )?(?:images|pictures|creations|photos)$/.test(t.toLowerCase().replace(/[!?.]+$/, '').trim())

/** The parameters for the real action, and which action: a model that may be billed always goes through the confirming one. */
export async function planImage(req: { prompt: string; style?: string; ratio?: string; count?: number }, o: { ratioExplicit?: boolean; personal?: boolean } = {}) {
  const st = useStudio.getState(); if (!st.catalog) await st.loadCatalog()
  const { catalog, prefs, connection } = useStudio.getState()
  const personal = o.personal || prefs.mode === 'personal'
  const model = personal ? catalog?.models.find((m) => m.id === prefs.personalModel) : (catalog && sharedModel(catalog.models)) || catalog?.models.find((m) => m.id === prefs.personalModel)
  let ratio = req.ratio ?? '1:1'; let note = ''
  if (model && !model.ratios.includes(ratio)) {
    if (o.ratioExplicit) return { error: `${model.label} can only make ${model.ratios.join(', ')} pictures, so I can’t make ${ratio}. ${personal ? 'Pick another model in Settings → Image generation.' : 'Connect your own API key for other shapes (Settings → Image generation).'}` }
    ratio = model.ratios[0]; note = ` (${model.label} makes ${model.ratios[0]} pictures only, so I used that.)`
  }
  const paid = !!(personal && model?.paid && connection.status === 'connected')
  return { action: paid ? 'generateImagePaid' : 'generateImage', params: { prompt: req.prompt, style: req.style, ratio, size: 'standard' as const, count: req.count ?? 1, ...(o.personal ? { access: 'personal' as const } : {}) }, note }
}
export { loadContext, patchContext }
