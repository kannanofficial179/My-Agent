/** Works out, from the words of an instruction alone, which control it is about. The result is drawn as an illustration and always labelled as one. */
import type { Control, Screen } from './types'

const NAME = '[A-Z0-9“"\'‘][\\w&\'’./+-]*(?:\\s+(?:[A-Z0-9][\\w&\'’./+-]*|with|and|to|for|of|a|the|as|in|on)(?=\\s|$|[.,;>]))*'
const PATH = new RegExp(`(?:select|click|choose|press|tap|open|go to|hit)(?:\\s+(?:on|the))*\\s+(${NAME}(?:\\s*(?:>|→|›)\\s*${NAME})+)`, 'i')
const ONE = new RegExp(`(?:[Ss]elect|[Cc]lick|[Cc]hoose|[Pp]ress|[Tt]ap|[Oo]pen|[Gg]o to)(?:\\s+(?:on|the))*\\s+["“‘']?(${NAME})`, 'g')
const FIELD = new RegExp(`\\b(?:enter|type|put|reenter|re-enter|confirm)\\b.*?\\b(?:in|into)(?: the)?\\s+["“]?(${NAME})["”]?\\s+(?:box|field)`, 'i')
const tidy = (s: string) => s.replace(/^["“‘']|["”’'.]+$/g, '').replace(/\s+(?:with|and|to|for|of|a|the|as|in|on)$/i, '').trim()
const kindOf = (l: string, t: string): Control['kind'] => (new RegExp(`${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["”]?\\s+(?:switch|toggle|check ?box)`, 'i').test(t) ? 'toggle' : new RegExp(`${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["”]?\\s+(?:menu|tab)`, 'i').test(t) ? 'menu' : 'button')
export function screenOf(text: string, app: string): Screen | undefined {
  const field = FIELD.exec(text), path = PATH.exec(text), after = [...text.matchAll(ONE)].map((m) => tidy(m[1])).filter((x) => x.length > 1 && !/^(?:The|This|Your|A|An|It|One|Any)$/.test(x))
  if (field) { const f = tidy(field[1]), ok = after.filter((x) => x !== f).slice(-1); return { app, path: [], controls: [{ label: f, kind: 'field' }, ...ok.map((label): Control => ({ label, kind: 'button' }))], target: 0 } }
  if (path) { const parts = path[1].split(/\s*(?:>|→|›)\s*/).map(tidy).filter(Boolean); if (parts.length > 1) return { app, path: parts.slice(0, -1), controls: [{ label: parts.at(-1)!, kind: 'menu' }], target: 0 } }
  if (!after.length) return undefined
  const labels = [...new Set(after)].slice(0, 4); return { app, path: [], controls: labels.map((label) => ({ label, kind: kindOf(label, text) })), target: 0 }
}
/** The program an instruction is about, if the request names one we can be sure of. */
export const appOf = (q: string) => /\b(excel|word|powerpoint|outlook|teams|onenote|chrome|edge|firefox|safari|gmail|google docs|google sheets|photoshop|vs ?code|visual studio code|windows|android|iphone|mac|ubuntu|whatsapp|telegram|zoom|slack|notion|figma|git|github|python|wordpress|spotify|youtube)\b/i.exec(q)?.[0].replace(/^\w/, (c) => c.toUpperCase()) ?? 'App'
