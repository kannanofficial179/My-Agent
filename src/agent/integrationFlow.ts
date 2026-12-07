/** Routes a request to a plugin only when the provider (or directions) is clearly named. */
export interface PluginCommand { plugin: string; op: string; input: string; write?: boolean }

export function parseIntegration(textIn: string): PluginCommand | null {
  const text = textIn.trim().replace(/[.?!]+$/, '')
  const t = text.toLowerCase()
  if (/\b(remind|reminder|alarm|play|every|daily)\b/.test(t) && !/^(send|add)\b.*\b(telegram|todoist)\b/.test(t)) return null
  const tail = (re: RegExp) => re.exec(text)?.[1]?.trim()
  let x: string | undefined
  if ((x = tail(/^(?:send|post) (?:a )?telegram(?: message)?(?: saying)?:? (.+)$/i)) || (x = tail(/^send (.+?) (?:to|on) telegram$/i))) return { plugin: 'telegram', op: 'send', input: x, write: true }
  if ((x = tail(/^add (?:a )?todoist task:? (.+)$/i)) || (x = tail(/^add (.+?) to todoist$/i))) return { plugin: 'todoist', op: 'add', input: x, write: true }
  if ((x = tail(/^(?:search|find) (?:in )?stack ?overflow (?:for )?(.+)$/i))) return { plugin: 'stackoverflow', op: 'search', input: x }
  if ((x = tail(/^(?:search|find) (?:in )?notion (?:for )?(.+)$/i)) || (x = tail(/^(?:search|find) (.+?) in notion$/i))) return { plugin: 'notion', op: 'search', input: x }
  if ((x = tail(/^(?:search|find) (?:in )?dropbox (?:for )?(.+)$/i)) || (x = tail(/^(?:search|find) (?:my )?(.+?) (?:in|on) (?:my )?dropbox$/i))) return { plugin: 'dropbox', op: 'search', input: x }
  if ((x = tail(/^(?:show |get )?(?:me )?(?:directions|route) to (.+)$/i)) || (x = tail(/^(.+?) ku (?:eppadi poganum|route|directions)$/i))) return { plugin: 'maps', op: 'directions', input: x }
  if (!/\b(show|list|check|get|what|latest|my|kaatu|paaru)\b/.test(t)) return null
  if (/\bgithub\b/.test(t)) return { plugin: 'github', op: /\brepo/.test(t) ? 'repos' : 'commits', input: '' }
  if (/\bgitlab\b/.test(t)) return { plugin: 'gitlab', op: 'projects', input: '' }
  if (/\btodoist\b/.test(t)) return { plugin: 'todoist', op: 'tasks', input: '' }
  if (/\btrello\b/.test(t)) return { plugin: 'trello', op: /\bboards?\b/.test(t) ? 'boards' : 'cards', input: '' }
  if (/\basana\b/.test(t)) return { plugin: 'asana', op: 'tasks', input: '' }
  return null
}
