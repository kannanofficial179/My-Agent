/** What someone means by "download Aranmanai 2 Tamil movie". Pure: no lookups, no guesses about which film it is. */
export interface FilmAsk {
  title: string; language?: string; year?: number; season?: number; episode?: number
  /** Height in lines: 1080 for "1080p". */ quality?: number; to?: 'device' | 'cloud'
  /** Only the film's own or its distributor's site. */ official?: boolean; /** Looked at already: "find another source". */ skip?: string[]; /** Which film of that name, once that is settled. */ id?: string
}
export type FilmWish = { kind: 'film'; ask: FilmAsk } | { kind: 'more'; change: Partial<FilmAsk>; another?: boolean } | { kind: 'list'; language?: string } | { kind: 'progress' }

/** Language names, with the film database's number for each. */
export const LANGS: Record<string, string> = { tamil: 'Q5885', hindi: 'Q1568', telugu: 'Q8097', malayalam: 'Q36236', kannada: 'Q33673', english: 'Q1860', bengali: 'Q9610', marathi: 'Q1571', punjabi: 'Q58635', gujarati: 'Q5137', urdu: 'Q1617', french: 'Q150', german: 'Q188', spanish: 'Q1321', italian: 'Q652', japanese: 'Q5287', korean: 'Q9176', chinese: 'Q7850', russian: 'Q7737', தமிழ்: 'Q5885' }
const LANG = Object.keys(LANGS).join('|'), FILM = '(?:movies?|films?|padam|padangal|cinema|படம்|serial|series|web series|short film|documentary|episode)'
const NOT = /\b(?:songs?|music|bgm|audio|mp3|ringtone|lyrics|photos?|pictures?|images?|wallpapers?|posters?|pdf|invoice|statement|report|apps?|software|games?|books?|ebook|subtitles?|reminder|remind|tasks?|notes?|chat|backup|backups)\b|பாட்டு|பாடல்/i
const tidy = (s: string) => s.replace(/https?:\/\/\S+/g, ' ').replace(/[“”"'’‘]/g, (c) => (c === '’' || c === "'" ? '’' : ' ')).replace(/[?!,]+|\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()
const height = (s: string): number | undefined => { const n = /\b(\d{3,4})\s?p\b/i.exec(s)?.[1]; return n ? Number(n) : /\b(?:4k|uhd|ultra hd)\b/i.test(s) ? 2160 : /\bfull ?hd\b/i.test(s) ? 1080 : /\bhd\b/i.test(s) ? 720 : undefined }
const CLOUD = /\s*\b(?:(?:and )?(?:save|send|put|keep|store)(?: it)? )?(?:to|in|into|on) (?:my |the |hobbay )*cloud\b/i, DEVICE = /\s*\b(?:(?:and )?(?:save|put|keep|store)(?: it)? )?(?:to|on|in|for) (?:my |this |the )?(?:device|phone|computer|laptop|pc|offline(?: library| watching| viewing)?)\b/i

/** Takes the details off a title, from the outside in, so a film called "1917" or "English Vinglish" keeps its name. */
export function details(raw: string): FilmAsk | null {
  let t = tidy(raw); const ask: FilmAsk = { title: '' }
  if (CLOUD.test(t)) { ask.to = 'cloud'; t = t.replace(CLOUD, ' ') } else if (DEVICE.test(t)) { ask.to = 'device'; t = t.replace(DEVICE, ' ') }
  ask.quality = height(t); t = t.replace(/\s*\b(?:in |at |with )?(?:\d{3,4}\s?p|4k|uhd|ultra hd|full ?hd|hd)(?: (?:quality|version|resolution|print))?\b/gi, ' ')
  const s = /\bs(?:eason)? ?(\d{1,2}) ?,? ?e(?:p(?:isode)?)? ?(\d{1,3})\b|\bseason (\d{1,2})\b|\bepisode (\d{1,3})\b/gi; for (const m of t.matchAll(s)) { const a = m[1] ?? m[3], b = m[2] ?? m[4]; if (a) ask.season = Number(a); if (b) ask.episode = Number(b) } t = t.replace(s, ' ').replace(/\s+/g, ' ').trim().replace(/^of /i, '')
  t = t.replace(/\s+(?:please|pls|now|for me|for free|free|legally|officially)$/i, '').trim()
  const end = (re: RegExp, keep?: (m: RegExpExecArray) => void) => { const m = re.exec(t); if (!m) return false; const rest = (t.slice(0, m.index) + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(); if (!rest) return false; keep?.(m); t = rest; return true }
  for (let i = 0; i < 6; i++) {
    const now = new Date().getFullYear() + 1
    if (!(end(new RegExp(`\\s+(?:full )?(?:length )?${FILM}$`, 'i')) || end(new RegExp(`^(?:the |a |an )?(?:full )?${FILM}\\s+(?:called |named |titled )?`, 'i')) || end(new RegExp(`\\s+(?:in )?(?:the )?(${LANG})(?: language| version| dubbed| dub)?$`, 'i'), (m) => { ask.language = m[1].toLowerCase() }) || end(new RegExp(`^(?:the |a )?(${LANG})\\s+${FILM}\\s+`, 'i'), (m) => { ask.language = m[1].toLowerCase() })
      || end(/\s*\(?\b((?:18|19|20)\d\d)\b\)?$/, (m) => { if (Number(m[1]) <= now) ask.year = Number(m[1]) }))) break
  }
  t = t.replace(/^(?:the )?(?:called|named|titled) /i, '').replace(/[\s:–-]+$/, '').trim(); if (ask.language === 'தமிழ்') ask.language = 'tamil'
  if (!t || t.length > 90 || new RegExp(`^(?:${LANG}|${FILM}|this|that|it|the|a|an|my|some|any|video|videos|this video|new|old|latest|best|good)$`, 'i').test(t)) return null
  for (const k of Object.keys(ask) as (keyof FilmAsk)[]) if (ask[k] === undefined) delete ask[k]
  return { ...ask, title: t }
}

const START = /^(?:(?:hey|ok|okay|please|pls|bobo|can you|could you|will you|i want to|i want you to|i need to|let’s)[\s,]+)*/i
/** `last`: a film is being talked about, so "in 1080p" and "another source" mean that one. */
export function parseFilm(text: string, last: boolean): FilmWish | null {
  if (/https?:\/\//i.test(text)) return null
  const t = tidy(text).replace(START, ''), low = t.toLowerCase(); if (!t || t.length > 200 || NOT.test(low)) return null
  if (/^(?:show|see|open|check|tell|what(?:’s| is)|how(?:’s| is))(?: me)? (?:the |my |that )?(?:(?:movie|film|video) )?download(?:ing)?(?:’s)? (?:progress|status|percentage|going)$|^(?:is|has) (?:the |my )?(?:(?:movie|film|video) )?download(?:ed)? (?:done|finished|complete|ready)(?: yet)?$|^how much (?:is|has been|has) (?:downloaded|the download done)$|^download (?:progress|status)$/.test(low)) return { kind: 'progress' }
  const lang = new RegExp(`\\b(${LANG})\\b`, 'i').exec(low)?.[1], MANY = '(?:movies|films|padangal|cinema)'
  if (new RegExp(`^(?:search|find|show|list|look for|get|which|what|see|browse)(?: me| for)?\\b.*\\b${MANY}\\b.*\\b(?:download|downloading|offline)\\b|^(?:search|find|show|list|look for|which|what|browse)(?: me| for)?\\b.*\\b(?:downloadable|free to download|public domain|creative commons)\\b.*\\b${MANY}\\b`).test(low) && !/\b(?:my|downloaded|have i)\b/.test(low)) return { kind: 'list', language: lang === 'தமிழ்' ? 'tamil' : lang }
  if (last) {
    const it = '(?:it|this|that|the)(?: same)?(?: (?:movie|film|one|video|padam))?', q = height(low)
    if (/^(?:find|look for|search(?: for)?|try|use|show|check|get|is there)(?: me)? (?:an?)?(?:other|different|any other)(?: (?:authori[sz]ed|official|legal|licensed|free|permitted))*(?: (?:download|movie|video))? (?:source|site|website|copy|link|option)s?$/.test(low)) return { kind: 'more', change: {}, another: true }
    if (/^(?:find|look for|show|search(?: for)?|get|check|use|is there)(?: me)? (?:the |an? )?official (?:download|source|site|website|copy)(?: (?:option|link|page|source))?s?$/.test(low)) return { kind: 'more', change: { official: true } }
    if (q && new RegExp(`^(?:find|get|download|search|look for|is there|do you have)(?: me)?(?: for)? ${it} (?:in|at) (?:\\d{3,4} ?p|4k|uhd|full ?hd|hd)(?: quality)?$|^(?:in |at )?(?:\\d{3,4} ?p|4k|full ?hd)(?: quality)?$`).test(low)) return { kind: 'more', change: { quality: q } }
    if (new RegExp(`^(?:find|search(?: for)?|look for) ${it} in (?:${LANG})$`).test(low) && lang) return { kind: 'more', change: { language: lang } }
  }
  // "download X movie", "find an authorised download of X", "X padam download pannu"
  const film = new RegExp(`\\b${FILM}\\b`, 'i').test(low) || /படம்/.test(low), named = film || !!lang || !!height(low) || /\((?:19|20)\d\d\)/.test(text)
  const get = /^(?:download|fetch) (.+)$/i.exec(t)?.[1] ?? /^(?:get|find|search(?: for)?|look for|save)(?: me)? (.+?)(?: (?:movie|film|padam))? (?:and |to |for )(?:download|save|keep)(?: it)?(?: (?:to|on|in|for) .+)?$/i.exec(t)?.[1] ?? /^(?:get|find|search(?: for)?|look for)(?: me)? (?:an? |the |any )?(?:(?:authori[sz]ed|official|legal|free|permitted) )*(?:download|copy)(?: (?:option|link|source))?s? (?:of|for) (.+)$/i.exec(t)?.[1]
    ?? /^(.+?) (?:download|tharavirakkam|பதிவிறக்க(?:ம்|ு)?)(?: (?:pannu|panu|pannunga|panni(?: thaa| kudu)?|seiyyu|செய்|பண்ணு))?$/i.exec(t)?.[1]
  if (!get || /^(?:this|that|the|my|it|indha|intha|current)(?: (?:video|movie|film|one|episode|padam))?\b(?: to\b.*| in\b.*)?$/i.test(get) || !named && !/^(?:find|get|search|look for)/i.test(t)) return null
  const ask = details(get); if (!ask) return null
  const to = CLOUD.test(t) ? 'cloud' as const : DEVICE.test(t) ? 'device' as const : undefined, q = height(t); return { kind: 'film', ask: { ...ask, ...(to ? { to } : {}), ...(q ? { quality: q } : {}) } }
}
/** A film's name from the long title people give uploads: "Bachelor | Full Movie | G. V. Prakash" → "Bachelor". */
export function filmOf(upload: string): string {
  const head = upload.split(/\s*(?:\|+|•|·|#|\s[-–—]\s|\[|\()\s*/).find((x) => x.trim().length > 1) ?? upload
  return head.replace(/\b(?:official|full (?:movie|film)|full|length|hd|4k|uhd|1080p|720p|latest|new|superhit|blockbuster|exclusive|uncut|with (?:english )?subtitles?|esubs?)\b/gi, ' ').replace(/\s+/g, ' ').trim() || upload.trim()
}
/** The request in words, for the record and the chat. */
export const spell = (a: FilmAsk) => `Find and download ${a.title}${a.year ? ` (${a.year})` : ''}${a.season ? ` season ${a.season}` : ''}${a.episode ? ` episode ${a.episode}` : ''}${a.language ? ` in ${a.language[0].toUpperCase()}${a.language.slice(1)}` : ''}${a.quality ? ` at ${a.quality}p` : ''}${a.to === 'cloud' ? ' to My Cloud' : ''}`
