/**
 * Everyday memory: picks up lasting things you say about yourself, answers questions about them later, and uses them.
 * Rules, not a language model, so it only keeps what was said plainly: no guesses, nothing uncertain, no secrets,
 * and sensitive things only after you agree.
 */
import type { Memory } from '@/db/types'
import { useApp } from '@/store/app'
import { patchContext, loadContext } from './context'
import { deleteMemory, listMemories, putMemory } from './memory'
import { listConversations, listMessages } from './storage'
import type { Reply } from './dialogue'

type Exec = (action: string, params: unknown, opts?: { source?: 'chat' | 'voice' }) => Promise<Reply>
export interface Statement { key: string; value: string; kind: Memory['kind']; expiresAt?: number }

const say = (text: string, ok = true, extra: Partial<Reply> = {}): Reply => ({ text, ok, source: 'local', ...extra })
const COLOURS = 'red|blue|green|black|white|yellow|orange|purple|violet|pink|brown|grey|gray|maroon|navy|teal|gold|silver|beige|cream'
const LANG = 'tamil|hindi|telugu|malayalam|english|kannada'
const GENRE = 'comedy|action|horror|romance|romantic|thriller|drama|sci-?fi|animation|crime|family'
export const SECRET = /\b(password|passcode|otp|pin|cvv|api[ _-]?key|secret|token)\b|sk-[A-Za-z0-9_-]{16,}|AIza[\w-]{20,}|\b(?:\d[ -]?){12,19}\b/i
const SENSITIVE = /\b(diagnos\w*|disease|diabet\w*|cancer|hiv|depress\w*|anxiety|pregnan\w*|medication|tablet for|religion|hindu|muslim|christian|caste|vote[ds]?|political|party member|gay|lesbian|bisexual|salary|income|debt|loan|bank|aadhaar|pan card|passport|address|phone number|mobile number)\b/i
const clean = (s: string) => s.replace(/\b(now|these days|the most|a lot|so much|very much|too)\b/g, ' ').replace(/\s+/g, ' ').replace(/^(the|a|an) /, '').trim()
export const canon = (s: string) => s.toLowerCase().replace(/favorite/g, 'favourite').replace(/\bcolor\b/g, 'colour').replace(/\bfilm(s)?\b/g, 'movie').replace(/\bmovies\b/g, 'movie').replace(/\bsongs\b/g, 'song').replace(/\s+/g, ' ').trim()

/** Lasting facts and preferences in one plain sentence, or null. */
export function extract(textIn: string, now = new Date()): Statement | null {
  const t = canon(textIn.replace(/[’‘]/g, "'").replace(/[.!]+$/, '')).replace(/^(?:hey |ok )?(?:bobo,? )?(?:remember (?:that )?|actually,? |and |also,? |so,? )*/, '').replace(/\bi'm\b/g, 'i am').replace(/\bit's\b/g, 'it is').replace(/\bdon't\b/g, 'do not')
  if (!t || t.length > 160 || /\?|^(what|which|who|where|when|why|how|do|does|can|could|is|are|will|would|should|play|open|add|create|show)\b/.test(t)) return null
  if (/\b(maybe|might|probably|i think|i guess|not sure|if i)\b/.test(t)) return null
  const fact = (key: string, value: string, kind: Memory['kind'] = 'preference'): Statement | null => { const v = clean(value); return v && v.length <= 80 && !/^(this|that|it|them|you|him|her|to)\b/.test(v) ? { key, value: v, kind } : null }
  let m: RegExpExecArray | null

  if ((m = /^(?:tomorrow|today|tonight|next week|this week(?:end)?) i (?:have|am|will|need to|got) (.+)$|^i (?:have|got) (.+ (?:tomorrow|today|tonight|next week))$/.exec(t))) {
    const days = /next week|week/.test(t) ? 8 : 2
    return { key: 'upcoming', value: t, kind: 'temporary', expiresAt: now.getTime() + days * 86400_000 }
  }
  if ((m = /^my favourite ([a-z ]{2,30}?) (?:is|are) (.+)$/.exec(t))) return fact(`favourite ${m[1]}`, m[2])
  if ((m = new RegExp(`^(${COLOURS}) is my favourite(?: colour)?(?: now)?$`).exec(t))) return fact('favourite colour', m[1])
  if ((m = /^(.+?) is my favourite ([a-z ]{2,30}?)(?: now)?$/.exec(t))) return fact(`favourite ${m[2]}`, m[1])
  if ((m = new RegExp(`^i (?:really )?(?:love|like|prefer)(?: the)?(?: colour)? (${COLOURS})(?: colour)?(?:[.,] (?:it is|its) my favourite.*)?$`).exec(t))) return fact('favourite colour', m[1])
  if (/^i (?:prefer|like|want)(?: you to give)? (?:short|brief|concise|simple) (?:answers?|repl\w+|explanations?)$/.test(t)) return { key: 'reply style', value: 'brief', kind: 'preference' }
  if (/^i (?:prefer|like|want) (?:long|detailed|full) (?:answers?|repl\w+|explanations?)$/.test(t)) return { key: 'reply style', value: 'friendly', kind: 'preference' }
  if ((m = new RegExp(`^i (?:love|like|prefer|enjoy)(?: listening to| watching)? (${LANG}) (song|music|movie)$`).exec(t))) return fact(`preferred ${m[2] === 'movie' ? 'movie' : 'song'} language`, m[1])
  if ((m = new RegExp(`^i (?:do not like|hate|dislike) (${GENRE})(?: movie)?$`).exec(t))) return fact(`dislikes ${m[1]} movie`, m[1])
  if ((m = new RegExp(`^i (?:love|like|prefer|enjoy) (${GENRE}) movie$`).exec(t))) return fact(`likes ${m[1]} movie`, m[1])
  if ((m = /^i (?:do not like|hate|dislike) (.+)$/.exec(t))) return fact(`dislikes ${clean(m[1])}`, m[1])
  if ((m = /^i (?:really )?(?:love|like|enjoy) (.+)$/.exec(t))) return fact(`likes ${clean(m[1])}`, m[1])
  if ((m = /^i (?:use|have|own)(?: a| an)? (.+?) (laptop|phone|mobile|computer|tablet|watch|bike|car)$/.exec(t))) return fact(m[2] === 'mobile' ? 'phone' : m[2], m[1], 'fact')
  if ((m = /^i work (?:as(?: a| an)?) (.+)$/.exec(t))) return fact('occupation', m[1], 'fact')
  if ((m = /^i am (?:a |an )((?:[a-z]+ )?(?:student|developer|engineer|teacher|designer|doctor|nurse|freelancer|manager))$/.exec(t))) return fact('occupation', m[1], 'fact')
  if ((m = /^i work (?:with|on) (.+)$/.exec(t))) return fact(`works with ${clean(m[1])}`, m[1], 'fact')
  if ((m = /^i (?:am )?(?:studying|study) (.+)$/.exec(t))) return fact('studies', m[1], 'fact')
  if ((m = /^i live in (.+)$/.exec(t))) return fact('home town', m[1], 'fact')
  if ((m = /^my ([a-z]+(?: [a-z]+){0,2}) (?:is|are) (.+)$/.exec(t)) && !/\b(task|note|reminder|alarm|battery|internet|code|song playing)\b/.test(m[1])) return fact(m[1], m[2], 'fact')
  return null
}

const OPPOSITE = (key: string) => (key.startsWith('likes ') ? `dislikes ${key.slice(6)}` : key.startsWith('dislikes ') ? `likes ${key.slice(9)}` : '')
const phrase = (s: Pick<Statement, 'key' | 'value'>) =>
  s.key.startsWith('likes ') ? `you like ${s.value}` : s.key.startsWith('dislikes ') ? `you don’t like ${s.value}` : s.key.startsWith('works with ') ? `you work with ${s.value}`
    : s.key === 'reply style' ? `you prefer ${s.value === 'brief' ? 'short' : 'detailed'} answers` : `your ${s.key} is ${s.value}`

/** Saves, replaces the opposite or the old value, and only then says it is remembered. */
export async function keep(s: Statement, statement: string): Promise<Reply> {
  try {
    const all = await listMemories()
    const old = all.find((x) => canon(x.key) === s.key)
    for (const x of all) if (OPPOSITE(s.key) && canon(x.key) === OPPOSITE(s.key)) await deleteMemory(x.id)
    const row = await putMemory({ kind: s.kind, key: s.key, value: s.value, source: 'you', statement, expiresAt: s.expiresAt })
    if (!(await listMemories()).some((x) => x.id === row.id && x.value === row.value)) throw new Error('not saved')
    if (s.key === 'reply style') await useApp.getState().patchSettings({ replyStyle: s.value === 'brief' ? 'brief' : 'friendly' })
    if (old && old.value.toLowerCase() !== s.value.toLowerCase()) return say(`Updated: ${phrase(s)} now (before it was ${old.value}).`)
    return say(`${/\bremember\b/i.test(statement) ? 'Memory updated.' : 'Nice!'} I’ll remember that ${phrase(s)}.`)
  } catch { return say('I couldn’t save that on this device, so I won’t remember it later.', false) }
}

const when = (at: number) => { const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400_000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : `on ${new Date(at).toLocaleDateString()}` }
const find = (all: Memory[], key: string) => all.find((m) => canon(m.key) === key)

/** Questions about yourself, answered from what was saved. Null when the question is not about that. */
async function recall(t: string): Promise<Reply | null> {
  const all = await listMemories()
  const told = (m: Memory, text: string) => say(`${text} You told me ${when(m.updatedAt)}.`)
  let m: RegExpExecArray | null
  if (/^(?:do you remember(?: what i (?:told|said)(?: you)?)?|what do you (?:know|remember) about me|what did i tell you)$/.test(t)) {
    return say(all.length ? `Here’s what I remember:\n${all.slice(0, 10).map((x) => `• ${x.kind === 'temporary' ? x.value : phrase({ key: x.key, value: x.value })}`).join('\n')}` : 'I haven’t saved anything about you yet.')
  }
  const key = (m = /^(?:what|which)(?: is| was|'s|s)? my (previous |old |earlier )?(.+)$/.exec(t)) ? m[2]
    : (m = /^(?:what|which) ([a-z ]+?) (?:do|did) i (?:like|love|prefer)(?: the)?(?: most| best)?$/.exec(t)) ? `favourite ${m[1]}`
      : (m = /^(?:what|which) ([a-z]+) (?:do|did) i (?:have|use|own)$/.exec(t)) ? m[1] : null
  if (key) {
    const previous = /^(previous |old |earlier )/.test((m?.[1] ?? ''))
    const hit = find(all, key) ?? find(all, `favourite ${key}`) ?? (/^favourite (song|music)/.test(key) ? find(all, 'favourite singer') ?? find(all, 'favourite artist') : undefined)
    if (hit) {
      if (previous) return hit.previous?.length ? say(`Before ${hit.value}, your ${hit.key} was ${hit.previous[0].value}.`) : say(`I only know the current one: ${hit.value}.`)
      return told(hit, `Your ${hit.key} is ${hit.value}!`)
    }
    // only claim the question when it is clearly about the user's own preferences
    return /^favourite |^(laptop|phone|occupation|home town|name)$/.test(key) ? say(`You haven’t told me your ${key} yet.`) : null
  }
  if ((m = /^do i like (.+)$/.exec(t))) {
    const x = clean(m[1]); if (find(all, `dislikes ${x}`)) return say(`No, you told me you don’t like ${x}.`)
    const yes = find(all, `likes ${x}`) ?? all.find((r) => r.key.startsWith('favourite') && r.value.toLowerCase() === x)
    return say(yes ? `Yes, you told me you like ${x}.` : `You haven’t told me either way about ${x}.`)
  }
  if ((m = /^(?:what did we (?:discuss|talk about|speak about)|what about)(?: (yesterday|last night|today))$/.exec(t))) {
    const start = new Date().setHours(0, 0, 0, 0); const [from, to] = m[1] === 'today' ? [start, start + 86400_000] : [start - 86400_000, m[1] === 'last night' ? start + 5 * 3600_000 : start]
    const lines: string[] = []
    for (const c of (await listConversations()).slice(0, 20)) for (const msg of await listMessages(c.id)) if (msg.role === 'user' && msg.at >= from && msg.at < to) lines.push(msg.text.slice(0, 80))
    return say(lines.length ? `${m[1] === 'today' ? 'Today' : 'Then'} you asked me:\n${lines.slice(-8).map((l) => `• ${l}`).join('\n')}` : `I have no saved conversation from ${m[1]}.`)
  }
  return null
}

/** "suggest a movie", "recommend some songs": built from saved preferences. */
async function suggest(t: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const m = /^(?:suggest|recommend)(?: me)?(?: some| a| an| few)? (movie|song|music)s?(?: for me)?$|^play (?:some )?songs? i like$/.exec(t)
  if (!m) return null
  const all = await listMemories()
  if (m[1] === 'movie') return movie({}, source, exec)
  const language = find(all, 'preferred song language')?.value
  const artist = (find(all, 'favourite singer') ?? find(all, 'favourite artist') ?? find(all, 'favourite music director'))?.value
  if (!language && !artist) return null
  return exec('generateMusicQueue', { mode: 'surprise', ...(language ? { language } : {}), ...(artist ? { artist } : {}) }, { source })
}

/** The movie conversation: genre, then language, skipping what memory already answers; then a real search. */
async function movie(have: { genre?: string; language?: string }, source: 'chat' | 'voice', exec: Exec): Promise<Reply> {
  const all = await listMemories()
  const liked = all.find((x) => /^likes .+ movie$/.test(x.key))?.value
  const genre = have.genre ?? (find(all, 'favourite movie genre')?.value || liked)
  const language = have.language ?? find(all, 'preferred movie language')?.value
  if (!genre) { await patchContext({ watch: { ...have, at: Date.now() } }); return say('What type of movie are you in the mood for?', true, { chips: ['Comedy', 'Action', 'Thriller', 'Romance'] }) }
  if (!language) { await patchContext({ watch: { ...have, genre, at: Date.now() } }); return say(`${genre[0].toUpperCase()}${genre.slice(1)} it is. Tamil or English?`, true, { chips: ['Tamil', 'English', 'Hindi'] }) }
  await patchContext({ watch: undefined })
  return exec('findStreamingVideos', { query: `${language} ${genre} movie` }, { source })
}

export async function personalFlow(textIn: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const t = canon(textIn.replace(/[’‘]/g, "'").replace(/[!?.,]+/g, ' ')).replace(/^(?:hey |ok )?bobo /, '').replace(/\bi'm\b/g, 'i am')
  const ctx = await loadContext()

  if (ctx.watch && Date.now() - ctx.watch.at < 10 * 60_000) {
    const genre = new RegExp(`^(?:some |a )?(${GENRE})(?: movie)?$`).exec(t)?.[1]
    const language = new RegExp(`^(?:in )?(${LANG})(?: movie)?$`).exec(t)?.[1]
    if (genre || language) return movie({ genre: genre ?? ctx.watch.genre, language: language ?? ctx.watch.language }, source, exec)
    await patchContext({ watch: undefined })                        // a different request ends the movie chat
  }
  if (/^(?:i want to|i wanna|let'?s) (?:watch|see) (?:a |some )?movie$/.test(t)) return movie({}, source, exec)

  const old = /^forget (?:my )?(?:old|previous) (.+)$/.exec(t)
  if (old) {
    const hit = find(await listMemories(), old[1])
    if (!hit?.previous?.length) return say(`I’m not keeping an old ${old[1]}.`)
    await putMemory({ kind: hit.kind, key: hit.key, value: hit.value, source: hit.source, previous: [] }); return say(`Forgotten. I only keep your current ${hit.key}: ${hit.value}.`)
  }
  const forget = /^forget (?:about )?(?:my )?(.+)$/.exec(t)
  if (forget) { const hit = find(await listMemories(), forget[1]); if (hit) { await deleteMemory(hit.id); return say(`Forgotten: your ${hit.key}.`) } }

  const answered = (await recall(t)) ?? (await suggest(t, source, exec))
  if (answered) return answered

  const s = extract(textIn)
  if (!s) return null
  if (SECRET.test(textIn)) return say('I don’t save passwords, codes, keys or card numbers.', false)
  if (SENSITIVE.test(textIn)) {
    await patchContext({ offer: { action: 'rememberFact', params: { text: textIn.trim() }, text: 'Remember this' } })
    return say('That sounds private. Do you want me to remember it? (yes / no)', true, { chips: ['Yes', 'No'] })
  }
  // A passing plan is noted for a few days; the sentence still goes on to the normal reminder handling.
  if (s.kind === 'temporary') { await putMemory({ kind: s.kind, key: `upcoming: ${s.value.slice(0, 40)}`, value: s.value, source: 'learned', statement: textIn.trim(), expiresAt: s.expiresAt }).catch(() => {}); return null }
  return keep(s, textIn.trim().slice(0, 200))
}
