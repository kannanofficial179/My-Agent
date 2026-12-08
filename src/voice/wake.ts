/** Pure wake-word rules, kept apart from the microphone so they can be tested. */
const WAKE = /^(?:(?:hey|hi|ok|okay) )?(?:bobo|bo bo|boba|bobbo)\b[ ,]*/i

/** The command after "Bobo" ('' if only the name was said), or null if the sentence was not addressed to Bobo. */
export function commandAfterWake(text: string): string | null {
  const t = text.replace(/\[unk\]/g, ' ').replace(/\s+/g, ' ').trim()
  const m = WAKE.exec(t)
  return m ? t.slice(m[0].length).trim() : null
}

/**
 * The full recogniser hears sentences well but often mishears a lone "Bobo"; the restricted one (name or "unknown") catches
 * the lone name but also fires inside ordinary speech. So its opinion only counts for a very short utterance.
 */
export function judge(full: string, heardName: boolean): string | null {
  const direct = commandAfterWake(full)
  if (direct !== null) return direct
  return heardName && full.trim().split(/\s+/).length <= 2 ? '' : null
}

export const isStop = (command: string) => /^(stop|stop listening|cancel|never ?mind|quiet|shut up|nothing)$/i.test(command.trim())
