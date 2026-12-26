/** What people say about their cloud files. Only their own photos, videos and cloud; “show me videos of cats” is somebody else’s. */
export type CloudAsk = { action: string; params: Record<string, unknown> }
const KIND = (w: string) => (/photo|picture|image/.test(w) ? 'photo' : /video/.test(w) ? 'video' : undefined)
const THING = '(photos?|pictures?|images?|videos?|files?)'

export function parseCloud(raw: string, files?: string[]): CloudAsk | null {
  const t = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim().replace(/^(?:(?:hey|ok|okay|please|bobo|can you|could you|would you)[, ]+)+/, '').replace(/ please$/, '')
  const cloud = /\bcloud\b/.test(t), inCloud = '(?: (?:in|from|on|of) (?:the |my )?(?:hobbay )?cloud(?: storage)?)?'
  let m: RegExpExecArray | null
  if (/^(?:upload|save|send|put|add|back ?up|store) .*\b(?:to|in|into|on) (?:the |my )?(?:hobbay )?cloud(?: storage)?$/.test(t) && !/\b(?:note|task|song|playlist)s?\b/.test(t)) return { action: 'uploadToCloud', params: files?.length ? { fileIds: files } : {} }
  if (files?.length) return null
  if (/^(?:(?:show|check|what's|what is|tell me|how much(?: is| of)?|how big is|how full is)(?: me)? ?)?(?:my |the )?(?:hobbay )?cloud(?: storage)?(?: storage)? (?:usage|space|size|used|is used|am i using|do i use|use)(?: am i using| do i use| is used)?$/.test(t) || /^how much (?:cloud )?(?:storage|space) (?:am i using|do i use|is used|have i used)(?: in| on)?(?: my| the)? cloud$|^how much cloud (?:storage|space) (?:am i using|do i use|is used|have i used|do i have used)$|^how (?:big|full) is my cloud(?: storage)?$/.test(t)) return { action: 'getCloudUsage', params: {} }
  if (/^(?:open|show|go to|take me to|launch)(?: me)? (?:my |the )?(?:hobbay )?cloud(?: storage| library| files| page)?$|^(?:my |hobbay )?cloud storage$/.test(t)) return { action: 'openCloud', params: {} }
  if (/^(?:open|show|go to)(?: me)? (?:my |the )?(?:local (?:media|photos|videos|files|library)|(?:photos|videos) (?:on|from) (?:this|my) (?:device|phone|computer))$/.test(t)) return { action: 'openCloud', params: { view: 'local' } }
  if ((m = /^(?:open|show)(?: me)? (?:my |the )?cloud (albums|folders|favou?rites|trash|photos|videos|activity)$/.exec(t))) return { action: 'openCloud', params: { view: m[1].replace('favorites', 'favourites') } }
  if ((m = new RegExp(`^(?:delete|remove|trash) (?:my |the )?(latest|newest|last|largest|biggest)(?: uploaded)? ${THING}${inCloud}$`).exec(t)) && (cloud || KIND(m[2]))) return { action: 'trashCloudFile', params: { pick: /larg|big/.test(m[1]) ? 'largest' : 'latest', kind: KIND(m[2]) } }
  if ((m = new RegExp(`^(?:delete|remove|trash) (?:the |my )?(?:${THING} )?(?:named |called )?["“]?(.+?)["”]? (?:from|in) (?:the |my )?cloud(?: storage)?$`).exec(t))) return { action: 'trashCloudFile', params: { query: m[2], kind: m[1] && KIND(m[1]) } }
  if ((m = new RegExp(`^(?:play|open|show|find|what is|what's|watch)(?: me)? (?:my |the )?(latest|newest|last|most recent|largest|biggest)(?: uploaded)? (photo|picture|image|video)(?: i uploaded)?${inCloud}$`).exec(t))) return { action: 'openCloudFile', params: { pick: /larg|big/.test(m[1]) ? 'largest' : 'latest', kind: KIND(m[2]) } }
  if ((m = new RegExp(`^(?:show|open|find|list|view|see)(?: me)? (?:my |the )?(recent |recently uploaded )?${THING}(?: i)? ?(?:uploaded |added |from )?(today|this week|this month)${inCloud}$`).exec(t)) && (cloud || /upload|added|\bmy\b/.test(t))) return { action: 'findCloudFiles', params: { kind: KIND(m[2]), since: m[3] === 'today' ? 'today' : m[3] === 'this week' ? 'week' : 'month' } }
  if ((m = new RegExp(`^(?:open|show|view|see)(?: me)? my (recent |latest |recently uploaded )?(photos|pictures|images|videos)${inCloud}$`).exec(t)) || (m = /^(?:open|show|view|see)(?: me)? (?:the |all )?()(photos|pictures|images|videos) (?:in|from|on) (?:the |my )?cloud$/.exec(t))) return { action: 'openCloud', params: { view: KIND(m[2]) === 'photo' ? 'photos' : 'videos' } }
  if ((m = new RegExp(`^(?:find|search(?: for)?|look for|open|show|play)(?: me)? (?:a |an |the |my )?(photo|picture|image|video|file)s? (?:named|called) ["“]?(.+?)["”]?${inCloud}$`).exec(t)) && (cloud || /photo|picture|image|video/.test(m[1]))) return { action: /^(?:open|play)/.test(t) ? 'openCloudFile' : 'findCloudFiles', params: { kind: KIND(m[1]), query: m[2] } }
  if (cloud && (m = /^(?:find|search(?: for)?|look for) ["“]?(.+?)["”]? (?:in|on|from) (?:the |my )?cloud(?: storage)?$/.exec(t))) return { action: 'findCloudFiles', params: { query: m[1] } }
  return null
}
