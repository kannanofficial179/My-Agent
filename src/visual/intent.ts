/** Whether a picture would help with this message, and which kind. Pure. Simple facts get words only. */
export type Want = { kind: 'guide' | 'diagram' | 'images'; subject: string; platform?: string } | { kind: 'compare'; subject: string; sides: [string, string] }
/** Hobbay's own things have their own help, and chess has its own teacher. */
const OURS = /\b(?:hobbay|bobo|you|your|my (?:tasks?|notes?|day|week|budget|habits?)|tasks?|reminders?|alarms?|playlists?|habits?|routines?|budgets?|workflows?|automations?|chess|checkmate|sudoku|puzzles?|openings?|dark mode|theme here)\b/i
const FACT = /\bhow (?:many|much|old|far|long|tall|big|often|fast)\b|\bwho (?:is|was)\b|\bwhen (?:is|was|did)\b/i
const PLATFORM: [string, RegExp][] = [['Android', /\bandroid\b/i], ['iPhone', /\b(?:iphone|ipad|ios)\b/i], ['Mac', /\b(?:mac(?:book|os)?|os x)\b/i], ['Windows', /\bwindows\b(?!\s+(?:clean|glass))/i], ['Linux', /\b(?:linux|ubuntu)\b/i], ['Web', /\b(?:web version|online version|on the web|in the browser)\b/i], ['phone', /\b(?:mobile|phone) (?:version|app)\b/i]]
export const platformIn = (t: string) => PLATFORM.find(([, re]) => re.test(t))?.[0]
const tidy = (s: string) => s.replace(/^(?:an?|the|some|me)\s+/i, '').replace(/[?!.\s]+$/, '').replace(/\s+(?:please|step by step|with (?:pictures?|images?|screenshots?|steps))$/i, '').trim()
const POLITE = /^(?:hey |ok(?:ay)? )?(?:bobo[, ]+)?(?:please |can you |could you |would you )?/i

/** Someone or something said before, or the person's own files: other parts of Bobo know what is meant. */
const EARLIER = /\b(?:him|her|them|he|she|they|his|their)\b|^(?:this|that|it|these|those)\b|\b(?:this|that|the|my|our|previous) (?:\w+ ){0,2}(?:documents?|reports?|files?|pdfs?|spreadsheets?|information|data|tabs?|pages?|results?)\b/i
export function wantOf(raw: string): Want | null { const w = read(raw); return w && w.kind !== 'images' && (EARLIER.test(w.subject) || w.kind === 'compare' && EARLIER.test(raw)) && !/\b(?:excel|word)\b/i.test(w.subject) ? null : w }
function read(raw: string): Want | null {
  const t = raw.trim().replace(/\s+/g, ' ').replace(POLITE, ''); let m: RegExpExecArray | null
  if (t.length < 6 || t.length > 260 || /https?:\/\//.test(t)) return null
  if ((m = /\b(?:diagram|flow ?chart|architecture|er diagram|schema|uml|mind ?map|infographic|org(?:anisation|anization)? chart)\b\s*(?:of|for|to show|showing|about|that shows|on)?\s*(.*)$/i.exec(t)) && (/^(?:draw|show|make|create|give|explain|generate|sketch|i (?:need|want))\b/i.test(t) || /\b(?:diagram|flow ?chart|mind ?map|infographic)\b/i.test(t))) { const lead = t.slice(0, m.index).replace(/^(?:draw|show|make|create|give|explain|generate|sketch|i (?:need|want))(?: me)?\s*(?:an?|the)?\s*/i, ''), subject = tidy(`${lead} ${m[1]}`.trim()); if (subject.length > 2 && !OURS.test(subject)) return { kind: 'diagram', subject: tidy(t) } }
  if ((m = /^(?:draw|plot|graph|sketch|show(?: me)?|visuali[sz]e)\s+(?:the |a )?(?:graph (?:of|for) |plot of |function |curve (?:of|for) )?(y\s*=\s*.+|[a-z0-9 ^*/+().-]*\bx\b[a-z0-9 ^*/+().-]*)$/i.exec(t)) && /[=^*/+()]|sin|cos|sqrt/.test(m[1])) return { kind: 'diagram', subject: `graph of ${m[1].trim()}` }
  if ((m = /^(?:visuali[sz]e|illustrate)\s+(.+)$/i.exec(t)) && !OURS.test(m[1])) return { kind: 'diagram', subject: tidy(m[1]) }
  if ((m = /^(?:what(?:'s| is| are) the )?(?:difference|differences) between (.+?) (?:and|vs\.?|&) (.+)$/i.exec(t) ?? /^compare (.+?) (?:and|with|to|vs\.?|versus|&) (.+)$/i.exec(t) ?? /^(.{2,40}?) (?:vs\.?|versus) (.{2,40})$/i.exec(t))) { const a = tidy(m[1]), b = tidy(m[2].replace(/ (?:side by side|visually|for me)$/i, '')); if (!OURS.test(`${a} ${b}`) && !/^(?:these|those|this|that|it|them|both|the (?:first|second|last))\b/i.test(a) && a && b && a.length < 60 && b.length < 60) return { kind: 'compare', subject: `${a} and ${b}`, sides: [a, b] } }
  if ((m = /^what (?:does|do) (?:an? |the )?(.+?) look like$/i.exec(t.replace(/\?$/, '')) ?? /^(?:show|find|get|give)(?: me)? (?:an? |some |the |real )*(?:pictures?|photos?|images?|reference images?) (?:of|for) (.+)$/i.exec(t) ?? /^(?:show me |what are )(?:the )?(parts of (?:an? |the )?.+)$/i.exec(t)) && !OURS.test(m[1])) return { kind: 'images', subject: tidy(m[1]) }
  if (FACT.test(t)) return null
  if ((m = /^(?:(?:show|teach|tell|explain|guide)(?: me)?(?: on)? )?(?:how (?:to|do (?:i|you|we)|can (?:i|we)|should i)|(?:the )?steps (?:to|for)|(?:a )?tutorial (?:on|for)|walk me through|guide me (?:to|through)|(?:the )?way to)\s+(.+)$/i.exec(t) ?? /^help me (?:to )?((?:install|set ?up|configure|connect|enable|turn on|turn off|change|lock|unlock|reset|remove|format|fix)\b.+)$/i.exec(t) ?? /^(.+?)\s+(?:epdi|eppadi|yepdi|epidi|eppudi)\s*(.*)$/i.exec(t) ?? /^(.+?)\s*எப்படி\s*(.*)$/.exec(t))) { const subject = tidy([m[1], m[2]].filter(Boolean).join(' ').replace(/\b(?:panrathu|pannuvathu|pandrathu|pannanum|seivathu|panradhu)\b/gi, '')); if (subject.length > 3 && !OURS.test(subject) && !/^(?:feel|be|become|say|pronounce|spell|cope|deal with|stop (?:worrying|feeling))\b/i.test(subject)) return { kind: 'guide', subject, platform: platformIn(t) } }
  return null
}

export type Follow = { do: 'go'; step: number } | { do: 'move'; by: 1 | -1 } | { do: 'explain'; step?: number } | { do: 'where' } | { do: 'after' } | { do: 'simpler' } | { do: 'more' } | { do: 'all' } | { do: 'platform'; platform: string }
const WORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, last: -1, final: -1 }
/** Follow-ups that only make sense with a visual just above. */
export function followOf(raw: string): Follow | null {
  const t = raw.toLowerCase().trim().replace(POLITE, '').replace(/[?!.]+$/, '').replace(/\s+/g, ' '); let m: RegExpExecArray | null
  if (/^(?:show me )?(?:the )?next(?: step| one)?$|^(?:continue|go on)(?: (?:from|to) (?:the )?(?:next )?step(?: \d+)?)?$|^adutha step$|^அடுத்த/.test(t)) return { do: 'move', by: 1 }
  if (/^(?:go )?(?:back|to the previous step)$|^(?:the )?previous(?: step| one)?$/.test(t)) return { do: 'move', by: -1 }
  if ((m = /^(?:(explain|what about|describe|help with|i'?m stuck (?:on|at)|more (?:about|on))|(?:show(?: me)?|go to|open|see))?\s*(?:the )?(?:step (?:number )?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)|(\w+) step)(?: again| more| in detail)?$/.exec(t))) { const w = m[2] ?? m[3], n = /^\d+/.test(w) ? Number.parseInt(w) : WORD[w]; if (n) return m[1] ? { do: 'explain', step: n } : { do: 'go', step: n }; if (/^(?:this|that|current)$/.test(w)) return { do: 'explain' } }
  if (/\b(?:exactly )?where (?:to|do i|should i|must i|can i) (?:click|press|tap|find it)\b|^(?:highlight|circle|mark|point (?:to|at)) (?:it|that|this|the)(?: \w+)?(?: (?:button|option|menu|field))?$|^enga click/.test(t)) return { do: 'where' }
  if (/^what (?:happens|will happen) (?:if|when|after) (?:i|you) (?:click|press|tap|select|do)\b/.test(t)) return { do: 'after' }
  if (/^(?:make|explain|say|show) (?:it|this|that) (?:much |a bit |even )?(?:simpler|simple|easier|shorter)$|^(?:simpler|simplify)(?: (?:it|this|please))?$|^(?:in )?simple(?:r)? (?:words|steps)$/.test(t)) return { do: 'simpler' }
  if (/^(?:show|give|find)(?: me)? (?:an?other|one more|more|different) (?:example|picture|image|photo|one|diagram)s?$/.test(t)) return { do: 'more' }
  if (/^(?:show|give)(?: me)? (?:the )?(?:complete|whole|full|entire|all) ?(?:the )?(?:process|steps|guide|thing)?$|^all (?:the )?steps$/.test(t)) return { do: 'all' }
  const p = platformIn(t) ?? (/\b(?:mobile|phone)\b/.test(t) ? 'phone' : undefined); if (p && t.split(' ').length <= 9 && /^(?:(?:give|show|tell)(?: me)?|what about|and|how about|now|same|do it|for|on|in|the)\b/.test(t)) return { do: 'platform', platform: p }
  return null
}
