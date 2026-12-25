/** What a message asks of the files in a chat. Pure. English, Thanglish and Tamil are brought to one English wording first. */
import type { Format } from './types'

const PAIRS: [RegExp, string][] = [
  // Tamil script
  [/சுருக்க(?:மாக|ம்|மா|ி)?(?:ச்)?\s*(?:சொல்லு(?:ங்கள்)?|கொடு(?:ங்கள்)?|தா|தரவும்)?/g, ' summarise '], [/முக்கிய(?:மான)?\s*தேதி(?:கள்|களை)?/g, ' important dates '], [/தேதி(?:கள்|களை)?/g, ' dates '], [/கடைசி\s*(?:நாள்|தேதி)|காலக்கெடு/g, ' deadline '],
  [/முந்தைய|முன்னாடி|பழைய/g, ' previous '], [/ஆவண(?:த்தை|த்துடன்|த்தோடு|ம்|ங்கள்)?|கோப்(?:பு|பை|புடன்)/g, ' document '], [/ஒப்பிடு(?:ங்கள்|க)?|ஒப்பிட்டு/g, ' compare '], [/விளக்(?:கு|குங்கள்|கவும்|கம்)/g, ' explain '],
  [/இரண்டாவது/g, ' second '], [/முதல்/g, ' first '], [/மூன்றாவது/g, ' third '], [/பாயிண்ட்|புள்ளி|குறிப்பை/g, ' point '], [/உருவாக்கு(?:ங்கள்)?|உருவாக்கி/g, ' create '], [/யார்\s*பொறுப்பு|பொறுப்பாளர்/g, ' who is responsible '], [/மொத்த(?:ம்|\s*செலவு)?/g, ' total '],
  [/(?:இந்த|இதை|இது)/g, ' this '], [/(?:அந்த|அதை|அது)/g, ' that '], [/என்ன/g, ' what '], [/(?<=[A-Za-z])-?(?:ஐ|யை|இல்|ல|உடன்|ஓட|ஆக)(?![\u0b80-\u0bff])/g, ' '],
  // Tamil in English letters
  [/\b(?:surukkama|surukama|churukkama|surukkam(?:aa)?|summary)\s*(?:ah?|aa)?\s*(?:sollu(?:nga)?|kudu(?:nga)?|thaa|pannu(?:nga)?|venum)\b/gi, ' summarise '], [/\bmukkiya(?:maana|mana)?\b/gi, ' important '], [/\b(?:thethi|thedhi)(?:gal)?\b/gi, ' dates '],
  [/\bmunnadi|\bpazhaya\b/gi, ' previous '], [/\b(?:compare|oppidu)\s*(?:pannu(?:nga)?|panni)\b/gi, ' compare '], [/\b(?:explain\s*(?:pannu(?:nga)?|panni)|vilakku(?:nga)?|puriya(?:ra|ira)\s*(?:maathiri|maadhiri|madhiri)\s*sollu(?:nga)?)\b/gi, ' explain '],
  [/\b(?:rendaavadhu|rendavadhu|irandavathu|rendavathu)\b/gi, ' second '], [/\bmudhal\b/gi, ' first '], [/\b(?:create|ready|make|convert|save)\s*(?:pannu(?:nga)?|panni\s*(?:kudu(?:nga)?|thaa))\b/gi, ' create '], [/\b(?:add|sethu|serthu)\s*(?:pannu(?:nga)?|kudu)\b/gi, ' add '], [/\b(?:remove|delete)\s*pannu(?:nga)?\b/gi, ' remove '], [/\b(?:maathu|change pannu)(?:nga)?\b/gi, ' change '],
  [/\byaaru?\s*(?:responsible|poruppu)\b/gi, ' who is responsible '], [/\b(?:indha|intha|idha|itha|idhu|ithu)\b/gi, ' this '], [/\b(?:andha|antha|adha|atha|adhu|athu)\b/gi, ' that '], [/\b(?:enna|yenna)\b/gi, ' what '], [/\b(?:mothama|mothamaa|motha)\b/gi, ' total '],
  [/(?<=\b(?:document|file|pdf|report|sheet|excel|word|photo|image))\s*(?:oda|ooda|kooda|odu)\b/gi, ' with '], [/(?<=\b(?:document|file|pdf|report|sheet|excel|word|photo|image|this|that))\s*(?:ah|la|le|ya|ku|ai)\b/gi, ' '],
]
export const canon = (text: string) => PAIRS.reduce((t, [re, to]) => t.replace(re, to), text).replace(/\s+/g, ' ').trim()

const FORMAT: [Format, RegExp][] = [['pptx', /\b(?:presentation|power ?point|pptx?|slides?|slide ?deck)\b/i], ['docx', /\b(?:word|docx?)\b/i], ['xlsx', /\b(?:excel|xlsx?|spread ?sheet)\b/i], ['csv', /\bcsv\b/i], ['md', /\bmark ?down\b|\bmd\b/i], ['txt', /\btext file\b|\btxt\b|\bplain text\b/i], ['pdf', /\bpdf\b/i]]
export const formatIn = (t: string): Format | undefined => FORMAT.find(([, re]) => re.test(t))?.[0]
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
export function ordinalIn(t: string): number | undefined {
  const w = new RegExp(`\\b(${ORD.join('|')})\\b`, 'i').exec(t)?.[1].toLowerCase(); if (w) return ORD.indexOf(w) + 1
  const n = /\b(\d{1,2})(?:st|nd|rd|th)\b|\b(?:point|difference|item|number|no\.?|#)\s*(\d{1,2})\b/i.exec(t); return n ? +(n[1] ?? n[2]) : undefined
}

export type Kind = 'summary' | 'deadline' | 'dates' | 'explain' | 'who' | 'compare' | 'which' | 'sheet' | 'cross' | 'recap' | 'list' | 'shorter' | 'create' | 'revise' | 'ask'
export interface Ask { kind: Kind; text: string; n?: number; want?: 'later' | 'earlier'; format?: Format; /** It says "file", "report", "sheet"… or points at one. */ about: boolean; strong: boolean }

const THING = /\b(?:documents?|files?|pdfs?|reports?|spread ?sheets?|excel|csv|sheets?|images?|photos?|pictures?|screenshots?|attachments?|slides?|presentations?|upload(?:ed|s)?)\b/i
const PART = /\b(?:introduction|intro|conclusion|sections?|headings?|title|summary table|table|paragraphs?|final version|executive summary|comparison|appendix|row)\b/i
const OTHER_APP = /\b(?:notion|google|zoho|dropbox|git ?hub|gitlab|trello|gmail|playlist|songs?|music|video|movie|reminder|alarm|task|budget|calendar|workflow|automation|chess|game)\b/i
export const isThing = (t: string) => THING.test(t)

export function readAsk(raw: string): Ask {
  const t = canon(raw).replace(/^(?:please|can you|could you|now|ok(?:ay)?|hey bobo|bobo)[,\s]+/i, ''); const low = t.toLowerCase(); const about = THING.test(t); const n = ordinalIn(t)
  const make = (kind: Kind, x: Partial<Ask> = {}): Ask => ({ kind, text: t, about, strong: about, n, ...x })
  const other = OTHER_APP.test(t)
  // "give me five advantages of AI File Intelligence" asks for an answer, not for a file
  const tells = /^(?:please )?(?:give|write|tell|show) (?:me |us )?(?:\w+ ){0,4}(?:advantages?|benefits?|pros|cons|disadvantages?|drawbacks?|limitations?|examples?|reasons?|differences?|ideas|tips|steps|details|information|info|explanation|overview|points?)\b/i.test(t) && !/\b(?:as|in|into|to) (?:an? |the )?(?:word|docx?|pdf|pptx?|power ?point|excel|xlsx?|csv|document|file|report|presentation)\b/i.test(t)
  const creates = !tells && /^(?:please )?(?:create|make|generate|write|prepare|build|draft|produce|export|convert|turn|save|download|give me)\b/i.test(t) || (!tells && /\b(?:create|export|convert)\b/i.test(t))
  const format = formatIn(t)
  // changing what was made comes before making something new: "create the final version", "generate the final version"
  if (!other && (/\bfinal(?:i[sz]e)?\b.{0,20}\b(?:version|it|report|document)\b|^finali[sz]e\b/i.test(t) || (/\b(?:add|include|insert|append|improve|rewrite|expand|change|correct|fix|update|remove|delete|rename|edit|replace|set)\b/i.test(t) && (PART.test(t) || (about && /\b(?:to|in|from|of) (?:the|this|that|my) (?:document|report|file|pdf|spreadsheet)\b/i.test(t)))))) return make('revise', { strong: true, format })
  if (!other && creates && (format || /\b(?:documents?|reports?|files?)\b/i.test(t)) && !/\b(?:weekly|daily|monthly|usage|progress|api|productivity)\b.{0,12}\breport/i.test(t) && !/\bfolder\b/i.test(t)) return make('create', { format, strong: true })
  if (/^(?:make|keep) (?:it|this|that|the answer|your answer) (?:\w+ )?(?:short|shorter|brief|concise|simpler)\b|^(?:shorter|in short|more briefly)\b|^shorten (?:it|this|that)\b/i.test(t)) return make('shorter')
  if (/\b(?:what|which|show|list)\b.{0,20}\b(?:files?|documents?)\b.{0,25}\b(?:upload|add|attach|share|sent|have|gave|created|made|here)/i.test(t)) return make('list', { strong: true })
  if (/\b(?:everything|all)\b.{0,30}\b(?:analy[sz]ed?|discuss(?:ed)?|so far|found|talked|covered)\b|\b(?:recap|sum up|summari[sz]e)\b.{0,25}\b(?:so far|conversation|chat|discussion)\b/i.test(t)) return make('recap', { strong: true })
  if (/\bcompar|\bdifferences? between\b|\bwhat(?:'s| is| has|’s)? (?:changed|different)\b/i.test(t)) return /\b(?:expens|spend|spent|cost|spread ?sheet|excel)\w*/i.test(t) && /\b(?:reports?|documents?|pdfs?)\b/i.test(t) ? make('cross', { strong: true }) : make('compare', { strong: about || /\b(?:them|both|these|two)\b/i.test(t) })
  if (/\bwhich\b.{0,40}\b(?:deadline|date|due)\b|\bwhich\b.{0,30}\b(?:later|earlier|sooner|first)\b/i.test(t) && /\b(?:later|latest|last|earlier|earliest|sooner|first)\b/i.test(t)) return make('which', { want: /\b(?:later|latest|last)\b/i.test(t) ? 'later' : 'earlier', n: undefined })
  if (/\b(?:explain|elaborate|clarify|more about|what does .{1,30} mean|simple (?:english|words|terms)|simpler)\b/i.test(t)) return make('explain')
  if (/\bwho\b.{0,30}\b(?:responsib|in charge|accountab|owns?|assign|complet|lead|handl|doing|does|do)\w*/i.test(t)) return make('who')
  if (/\b(?:summar|key points?|main points?|important points?|gist|overview|tl;?dr|what (?:is|does) (?:this|that|the) (?:document|file|pdf|report|image|photo|picture)\b(?! (?:deadline|date|say(?:ing)? (?:about|on|regarding)|mention|tell)))/i.test(low) || /^(?:analy[sz]e|read|review|check|go through)\b.{0,12}\b(?:this|the|my|that|it)\b.{0,20}\b(?:document|file|pdf|report|image|photo|picture|presentation)/i.test(t)) return make('summary', { strong: about || /\b(?:this|it|that)\b/i.test(t) })
  if (/\b(?:dates)\b/i.test(t)) return make('dates')
  if (/\bdeadlines?\b|\bdue date\b|\blast date\b/i.test(t)) return make('deadline')
  if (/\b(?:expens|spend|spent|spreadsheet|excel|total|category|categories|duplicat|formula|average|rows?|columns?|cells?|highest|lowest)\w*/i.test(t)) return make('sheet')
  return make('ask')
}
/** Asks to have something explained without saying what: "could you please explain me", "enaku explain pannu". */
export const bareAsk = (raw: string) => /^(?:(?:hi|hey|hello|bobo|please|pls|kindly|can|could|would|will|you|just|now|enakku|enaku|எனக்கு|konjam)[\s,]+)*(?:explain|describe|elaborate|clarify|read|help|tell|teach|analy[sz]e|check|see)(?:[\s,]+(?:me|to|us|this|it|that|about|please|pls|the|fully|full|in|detail|details|simply|clearly|briefly|document|file|pdf|properly))*[\s.!?]*$/i.test(canon(raw))
/** Points at something said or shown a moment ago. */
export const pointsBack = (t: string) => /\b(?:it|its|that|this|those|these|them|both|there|previous|second|third|first|above|earlier|same)\b/i.test(t)
export const wantsPast = (t: string) => /\b(?:previous|earlier|last|past|other|old|before|yesterday)\b.{0,25}\b(?:reports?|documents?|files?|pdfs?|spread ?sheets?|chats?|conversations?|analysis|discussion|session)\b|\bwe (?:discussed|talked about|analy[sz]ed|looked at|spoke)\b/i.test(t)
