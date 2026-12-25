/**
 * What a message means given what was said before it. It doesn't look for fixed sentences: it takes away the words that only ask
 * ("what are", "give me"), point ("its", "the second one") or name an aspect ("advantages"), and looks at what is left. Nothing left
 * means the message leans on the conversation; a subject left means it brings its own.
 */
import { canon, ordinalIn } from '@/files/request'
import { FEATURES, type Feature } from './features'
import type { Talk, Topic } from './state'

export type Aspect = 'what' | 'good' | 'bad' | 'example' | 'free' | 'offline' | 'private' | 'simple' | 'short' | 'more' | 'why' | 'how' | 'compare' | 'same'
const ASPECTS: [Aspect, RegExp][] = [
  ['bad', /\b(?:dis-?advantages?|drawbacks?|cons|downsides?|limitations?|limits?|weakness(?:es)?|problems? with|kurai(?:gal|kal)?|theemai(?:gal)?)\b|குறை(?:கள்|பாடு)?|தீமை(?:கள்)?/i],
  ['good', /\b(?:advantages?|benefits?|pros|strengths?|good points?|plus points?|nanmai(?:gal|kal)?|payan(?:gal)?|usefulness)\b|நன்மை(?:கள்|களை)?|பயன்(?:கள்)?/i],
  ['example', /\b(?:examples?|instances?|sample|udh?ara?nam|utharanam|edutt?hukk?att?u)\b|உதாரணம்|எடுத்துக்காட்டு/i],
  ['free', /\b(?:free(?: of (?:cost|charge))?|cost|costs|price|paid|pay|charges?|money|ilavasam|ilavasama|kaasu|kasu|panam)\b|இலவச(?:ம்|மா|மாக)?|காசு|பணம்|கட்டணம்/i],
  ['offline', /\b(?:offline|without (?:the |an? )?(?:internet|net|network|wi-?fi|connection)|no (?:internet|net|connection)|(?:inter)?net il(?:l)?a(?:ma|mal)?(?:yum)?)\b|ஆஃப்லைன்|ஆப்லைன்|இணையம் இல்லா(?:மல்|மலும்)?/i],
  ['private', /\b(?:private|privacy|safe|secure|security|padhukaapp?u?)\b|பாதுகாப்ப(?:ு|ா|ானதா)|ரகசிய/i],
  ['simple', /\b(?:simpl(?:er|e|y|ify)|easier|easy(?: words| way| ah)?|easily|layman(?:['’]?s)?(?: terms)?|like i(?:['’]?m| am) (?:five|5|a (?:child|kid))|puriya(?:la|vil+ai|dha|ra maadhiri)|(?:do not|don['’]?t|didn['’]?t) (?:understand|get (?:it|that)))\b|எளி(?:மை|தாக|மையாக|தா)|புரிய(?:வில்லை|ல)/i],
  ['short', /\b(?:short(?:er|en|ly)?|brief(?:ly|er)?|concise|in (?:one|a) (?:line|sentence)|surukk?a(?:ma|maa|m)?|sururkama)\b|சுருக்க(?:மாக|மா|ி|ம்)/i],
  ['compare', /\b(?:compar(?:e|ison)|difference(?:s)? between|versus|vs|which (?:one )?is better|oppidu|compare pannu)\b|ஒப்பி(?:டு|டுக)|வேறுபாடு/i],
  ['same', /\b(?:do the same|same (?:thing|for|question|as)|adhe maadhiri|adhey? pol(?:a)?)\b|அதே போல/i],
  ['more', /\b(?:continue|go on|carry on|keep going|elaborate|more(?: details?| about)?|further|in detail|deeper|innum(?: konjam)?|thodar|melum|virivaa?ga?)\b|மேலும்|தொடர|விரிவாக|இன்னும்/i],
  ['why', /\b(?:why|yen|yaen|matters?|important|importance|mukkiyam|reasons?)\b|ஏன்|முக்கிய/i],
  ['how', /\b(?:how|eppadi|yeppadi|epdi)\b|எப்படி/i],
  ['what', /\b(?:what|explain|describe|define|meaning|mean|means|overview|enna|yenna|na enna|vilakk?u|vilakkam|explain pannu)\b|என்ன|விளக்க(?:ு|வும்|ம்)?|என்றால்/i],
]
/** Words that carry no subject of their own. */
const EMPTY = new Set(('a an the is are was were be been it its it’s it\'s this that these those they them their there here he she his her him of for in on at to from with about by as and or but so then also again me my i you your yours we us our can could would should will do does did done have has had please tell give show say let lets let\'s make made put get need want know see one ones thing things point points item items option options number part parts word words way work works working use using used uses called okay ok bobo hey well now just really actually any some all each every both other another same first second third fourth fifth sixth seventh eighth ninth tenth last previous earlier before next above below two three four five six seven eight nine ten answer reply explanation version statement topic feature features kind sort like much many very too yes no hmm which who when where if not only still more else what\'s whats ' +
  'adhu athu idhu ithu adha atha idha itha adhoda athoda idhoda ithoda adhukku athukku idhukku andha antha indha intha adhula idhula onnu onna oru rendavadhu irandavadhu moonavadhu moonaavadhu mudhal kadaisi pathi pathii patthi sollu sollunga solu kudu kudunga thaa pannu pannunga panna ah aa la le oda ku kku na naa da pa enakku unga un en ennenna irukka irukku iruka varuma seiyuma seiyum mudiyuma aaguma aagum velai vela nalla aana ellaam rendum rendaiyum maathu maatru konjam tamil english thanglish tamilla tamilil').split(' '))
const TAMIL_EMPTY = /^(?:இது|அது|இந்த|அந்த|இதன்|அதன்|இதை|அதை|இதற்கு|அதற்கு|இதனால்|பற்றி|சொல்(?:லு|லுங்கள்|லவும்)?|கொடு(?:ங்கள்|க்கவும்)?|ஒரு|ஒன்று|முதல்|இரண்டாவது|மூன்றாவது|நான்காவது|ஐந்தாவது|கடைசி|தமிழில்|தமிழ்ல|ஆங்கிலத்தில்|எனக்கு|தா|தாருங்கள்|வேலை|செய்யுமா|இருக்கா|இரண்டையும்|நன்மை|விளக்கு|யா|ஆ)$/
const POINT = /\b(?:it|its|it['’]s|this|that|these|those|them|they|their|the (?:same|other|previous|last|first|second|third|fourth|fifth|\d+(?:st|nd|rd|th)) ?(?:one|thing|point|option)?|both|adhu|athu|idhu|ithu|adhoda|athoda|idhoda|ithoda|adhukku|idhukku|adha|idha|adhula|idhula|andha|antha|indha|intha)\b|இது|அது|இதன்|அதன்|இதை|அதை|இந்த|அந்த|இதற்கு|அதற்கு/i
/** Orders to the app are never questions about what was said. */
const ORDER = /^(?:please |can you |could you |bobo,? |hey bobo,? )*(?:add|save|put|create|set|open|close|play|pause|stop|start|delete|remove|remind|turn|switch|move|send|share|download|mark|complete|book|call|navigate|search|find|undo|resign|restart|resume|cancel|pin|rename|lock|unlock|import|export|note|schedule|plan|connect|record)\b/i
export const RETRY = /^(?:please )?(?:re-?try|try (?:it |that )?again|once more|again please|answer (?:it |that )?again|marubadi(?:yum)? (?:sollu|try pannu))[.! ]*$|^மீண்டும்(?: சொல்லு)?[.!]?$/i
export const IN_TAMIL = /\b(?:in|to|into) tamil\b|\btamil(?:la|le|il)\b|\btamil (?:la|le)\b|தமிழில்|தமிழ்ல/i

const NTH: [RegExp, number][] = [[/முதல்|\bmudhal(?:avadhu)?\b/i, 1], [/இரண்டாவது|\b(?:rendavadhu|irandavadhu|rendaavadhu)\b/i, 2], [/மூன்றாவது|\b(?:moonavadhu|moonaavadhu|munravadhu)\b/i, 3], [/நான்காவது|\bnaalavadhu\b/i, 4], [/ஐந்தாவது|\banjavadhu\b/i, 5]]
/** Which item: 1 for the first, -1 for the last. */
export function nth(t: string): number | undefined { const x = NTH.find(([re]) => re.test(t)); if (x) return x[1]; const o = ordinalIn(t); if (o) return o; if (/\b(?:the )?last (?:one|point|item|option|advantage|benefit|reason|example|step)\b|கடைசி|\bkadaisi\b/i.test(t)) return -1; const n = /^(?:number |no\.? ?|#)?(\d{1,2})[.!]?$/.exec(t.trim()); return n ? +n[1] : undefined }
const count = (t: string) => { const m = /\b(two|three|four|five|six|seven|eight|nine|ten|\d{1,2}) (?:main |key |big )?(?:advantages?|benefits?|pros|examples?|reasons?|drawbacks?|disadvantages?|limitations?)\b/i.exec(t)?.[1].toLowerCase(); return m ? (/\d/.test(m) ? +m : ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(m) + 2) : undefined }

export interface Ask {
  text: string; /** Leans on what was said before. */ follow: boolean
  aspect?: Aspect; n?: number; count?: number; /** Points at something ("it", "that"). */ points: boolean
  /** The subject the message names itself. */ topic?: Topic; topics: Topic[]; subject?: string; /** What is left once asking words are gone. */ rest: string[]
  tamil: boolean; order: boolean
}
const asTopic = (f: Feature): Topic => ({ title: f.title, id: f.id, by: 'feature' })
export function read(raw: string, talk?: Talk): Ask {
  const text = raw.trim(); const t = text.replace(/[“”"]/g, ' '); 
  let left = ` ${t} `; const topics: Topic[] = []
  for (const f of FEATURES) { const own = new RegExp(`\\b${f.title}\\b`, 'i'); const by = own.test(left) ? own : f.alias.test(left) ? f.alias : undefined; if (by) { topics.push(asTopic(f)); left = left.replace(by, ' ').replace(/\b(?:in|of|inside) hobbay\b/i, ' ') } }
  // something talked about before, by its own name
  for (const e of [...(talk?.entities ?? [])].reverse()) { const name = e.title.toLowerCase(); if (name.length > 3 && left.toLowerCase().includes(name) && !topics.some((x) => (x.id ?? x.title) === (e.id ?? e.title))) { topics.push(e); left = left.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ') } }
  const hits = ASPECTS.filter(([, re]) => re.test(left)); const n = nth(t) ?? nth(canon(t)); const order = ORDER.test(t); const points = POINT.test(t)
  let rest = left; for (const [, re] of ASPECTS) rest = rest.replace(new RegExp(re.source, 'gi'), ' ')
  const words = rest.toLowerCase().replace(/[’]/g, "'").split(/[^\p{L}\p{M}\p{N}'+#-]+/u).filter((w) => w && !EMPTY.has(w) && !TAMIL_EMPTY.test(w) && !/^\d+(?:st|nd|rd|th)?$/.test(w) && w !== "'s")
  // the plain word for a feature ("music") counts when it is all that is left of a question about it
  const loose = topics.length ? undefined : FEATURES.find((f) => f.loose?.test(left) && !left.replace(f.loose, ' ').toLowerCase().split(/[^\p{L}\p{M}\p{N}'-]+/u).some((w) => words.includes(w)))
  let aspect: Aspect | undefined = hits[0]?.[0]; const has = (a: Aspect) => hits.some(([x]) => x === a)
  // "explain the second advantage" is about that point, not a request for the whole list; "example of the third advantage" is an example
  if (n !== undefined && (aspect === 'good' || aspect === 'bad')) aspect = (['example', 'simple', 'short', 'why'] as Aspect[]).find(has) ?? 'what'
  if (loose && !order && aspect && (['good', 'bad', 'free', 'offline', 'private', 'compare'].includes(aspect) || (/\b(?:what|how) about\b/i.test(t) && aspect === 'what'))) { topics.push(asTopic(loose)); words.length = 0 }
  const topic = topics[0]; const bare = !words.length && !topics.length
  const follow = !order && !!talk && bare && (!!aspect || n !== undefined || points) && !/^(?:what|who|why not)[?.! ]*$/i.test(t.trim())
  return { text, follow, aspect, n, count: count(t), points, topic, topics, subject: words.length ? words.join(' ').slice(0, 80) : undefined, rest: words, tamil: IN_TAMIL.test(t) || /[\u0b80-\u0bff]/.test(t), order }
}
