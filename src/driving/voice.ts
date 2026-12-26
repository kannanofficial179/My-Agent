/** What people say to Bobo about driving, in English, Tamil and Thanglish. Short music orders are only taken here during a journey, when that is what they mean. */
export type DriveAsk = { action: string; params: Record<string, unknown> }
const MODE = '(?:driving|drive|car) ?mode', TA = 'டிரைவிங் ?(?:மோடு|மோட்)|கார் ?மோடு'

export function parseDrive(raw: string, active: boolean): DriveAsk | null {
  const t = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:(?:hey|ok|okay|please|bobo|can you|could you|now) )+/, '').replace(/ (?:please|bobo|da|pa|nga)$/, '')
  const is = (...r: RegExp[]) => r.some((x) => x.test(t)), a = (action: string, params: Record<string, unknown> = {}): DriveAsk => ({ action, params })
  if (is(new RegExp(`^(?:exit|stop|close|end|leave|quit|turn off|switch off|deactivate) (?:the )?${MODE}$`), new RegExp(`^${MODE} (?:off|close pannu|off pannu|niruthu|mudi|venam)$`), new RegExp(`^(?:${TA}) ?(?:ஆஃப்|நிறுத்து|மூடு|வேண்டாம்)`)) || (active && is(/^(?:exit|end (?:the )?(?:drive|journey|trip)|stop driving|வெளியேறு|veliya po)$/))) return a('exitDrivingMode')
  if (is(new RegExp(`^(?:(?:start|open|activate|enter|launch|begin|turn on|switch on|go to|show) (?:the )?)?${MODE}(?: on| start| start pannu| on pannu| open pannu| thira| podu)?$`), new RegExp(`^(?:${TA})(?: ?(?:ஆன்|திற|தொடங்கு|போடு).*)?$`), /^(?:i'm|i am|im) (?:driving|starting (?:the|my) drive)(?: now)?$/)) return a('openDrivingMode')
  if (is(/^(?:(?:show|tell|what's|what is|say)(?: me)? )?(?:my |the )?(?:current )?trip(?: distance| meter)?$/, /^how (?:far|many (?:km|kilomet(?:er|re)s)) (?:have i|did i|i've) (?:driven|travell?ed|gone|come|drive|travel)(?: so far| today)?$/, /^(?:evlo|evvalavu|ethana|ethanai) (?:dhooram|dooram|thooram|km|kilometer)\b/, /எவ்வளவு (?:தூரம்|கிலோமீட்டர்)|எத்தனை (?:கிலோமீட்டர்|கி ?மீ)|பயண தூரம்/)) return a('getTripDistance')
  if (is(/^(?:(?:show|tell|what's|what is|say)(?: me)? )?(?:my |the )?(?:current |driving |car )?speed(?: now)?$/, /^how fast am i(?: going| driving| moving)?(?: now)?$/, /^(?:evlo|evvalavu|enna) speed\b|^speed (?:enna|evlo|sollu)/, /வேகம் (?:என்ன|எவ்வளவு|சொல்)|எவ்வளவு வேகம்|ஸ்பீட் என்ன/) && (active || !/^(?:the )?speed$/.test(t))) return a('getCurrentSpeed')
  if (!active) return null
  if (is(/^(?:(?:switch|change|go|set)(?: it)?(?: to)? )?(?:the )?night(?: mode| look| theme)?(?: on| podu| on pannu)?$/, /^(?:இரவு|நைட்) ?(?:மோடு|மோட்)?/)) return a('setDrivingLook', { look: 'night' })
  if (is(/^(?:(?:switch|change|go|set)(?: it)?(?: to)? )?(?:the )?day(?:light)?(?: mode| look| theme)?(?: on| podu| on pannu)?$/, /^(?:பகல்|டே) ?(?:மோடு|மோட்)?/)) return a('setDrivingLook', { look: 'day' })
  if (is(/^(?:(?:switch|change|go|set)(?: it)?(?: to)? )?auto(?:matic)?(?: mode| look| theme)$/)) return a('setDrivingLook', { look: 'auto' })
  if (is(/^(?:start )?(?:a )?(?:new journey|new trip)$|^reset (?:the |my )?trip(?: distance)?$|^pudhu (?:trip|payanam)|^புதிய பயணம்/)) return a('startNewJourney')
  // music, said short
  if (is(/^(?:pause|pause (?:the )?(?:music|song)|stop (?:the )?(?:music|song)|(?:paattu|pattu|paatu|song|music)(?:a|ai)? (?:niruthu|niruthunga|stop pannu|pause pannu))$/, /^(?:பாட்டு|பாட்டை|பாடலை|பாடல்|இசையை|இசை) ?(?:நிறுத்து|நிப்பாட்டு)/)) return a('pauseMusic')
  if (is(/^(?:play|resume|continue|play (?:the |some )?(?:music|songs?)|(?:paattu|pattu|paatu|song|music) (?:podu|podunga|play pannu|start pannu))$/, /^(?:பாட்டு|பாடல்|இசை) ?(?:போடு|போடுங்க|ப்ளே)/)) return a('resumeMusic')
  if (is(/^(?:next|skip|next (?:song|track|one)|skip (?:this |the )?(?:song|track)|(?:adutha|aduththa|next) (?:paattu|pattu|paatu|song)(?: podu)?)$/, /^அடுத்த (?:பாட்டு|பாடல்)?/)) return a('nextTrack')
  if (is(/^(?:previous|back|go back|(?:previous|last) (?:song|track|one)|(?:munnadi|mundhina|mundhaiya|pazhaya) (?:paattu|pattu|paatu|song)(?: podu)?)$/, /^(?:முந்தைய|முன்னாடி|முந்தின) (?:பாட்டு|பாடல்)/)) return a('previousTrack')
  let m = /^(?:set |change |turn )?(?:the )?(?:volume|sound)(?: to| at)? (\d{1,3})(?: ?%| percent)?(?: vai| la vai)?$/.exec(t); if (m) return a('setMusicVolume', { percent: Math.min(100, +m[1]) })
  m = /^(?:turn |make )?(?:the |it )?(?:(?:volume|sound|music) )?(?:up|louder|increase|(?:athigam|adhigam|jaasthi|jasthi|kootu|koottu)(?: pannu| vai)?)(?: the (?:volume|sound))?$/.exec(t); if (m || is(/^increase (?:the )?(?:volume|sound)$/, /^turn up (?:the )?(?:volume|sound|music)$/, /(?:சத்தம்|சத்தத்தை|ஒலியை?|வால்யூம்) ?(?:கூட்டு|அதிக)/)) return a('setMusicVolume', { delta: 15 })
  m = /^(?:turn |make )?(?:the |it )?(?:(?:volume|sound|music) )?(?:down|quieter|softer|decrease|(?:kammi|korai|kurai)(?: pannu| vai)?)(?: the (?:volume|sound))?$/.exec(t); if (m || is(/^(?:decrease|reduce|lower) (?:the )?(?:volume|sound)$/, /^turn down (?:the )?(?:volume|sound|music)$/, /(?:சத்தம்|சத்தத்தை|ஒலியை?|வால்யூம்) ?(?:குறை|கம்மி)/)) return a('setMusicVolume', { delta: -15 })
  return null
}
