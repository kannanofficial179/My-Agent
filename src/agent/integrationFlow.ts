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
  const HOOKS = 'slack|teams|microsoft teams|zapier|webhook'
  const hookId = (n: string) => (n === 'microsoft teams' || n === 'teams' ? 'microsoft-teams' : n === 'webhook' ? 'webhooks' : n)
  if ((x = tail(new RegExp(`^(?:send|post) (?:a )?(?:${HOOKS}) (?:message )?(?:saying )?:?\\s*(.+)$`, 'i')))) { const n = /^(?:send|post) (?:a )?(microsoft teams|slack|teams|zapier|webhook)/i.exec(text)?.[1].toLowerCase() ?? ''; if (n) return { plugin: hookId(n), op: 'send', input: x, write: true } }
  if ((x = tail(new RegExp(`^send (.+?) (?:to|on) (${HOOKS})$`, 'i')))) { const n = /(microsoft teams|slack|teams|zapier|webhook)$/i.exec(text)?.[1].toLowerCase() ?? ''; if (n) return { plugin: hookId(n), op: 'send', input: x, write: true } }
  if ((x = tail(/^add (?:a )?google task:? (.+)$/i)) || (x = tail(/^add (.+?) to google tasks$/i))) return { plugin: 'google-tasks', op: 'add', input: x, write: true }
  if ((x = tail(/^add (?:a )?microsoft (?:to do )?task:? (.+)$/i)) || (x = tail(/^add (.+?) to microsoft to do$/i))) return { plugin: 'microsoft-to-do', op: 'add', input: x, write: true }
  if ((x = tail(/^(?:add|log|note) (?:an? )?expense:? (.+)$/i))) return { plugin: 'expense-tracking', op: 'add', input: x }
  if ((x = tail(/^(?:search|find) (?:on |in )?spotify (?:for )?(.+)$/i)) || (x = tail(/^(?:search|find) (.+?) (?:on|in) spotify$/i))) return { plugin: 'spotify', op: 'search', input: x }
  if ((x = tail(/^(?:search|find) (?:on |in )?youtube music (?:for )?(.+)$/i)) || (x = tail(/^(?:search|find) (.+?) (?:on|in) youtube music$/i))) return { plugin: 'youtube-music', op: 'search', input: x }
  if ((x = tail(/^(?:search|find) (?:on |in )?apple music (?:for )?(.+)$/i)) || (x = tail(/^(?:search|find) (.+?) (?:on|in) apple music$/i))) return { plugin: 'apple-music', op: 'search', input: x }
  if ((x = tail(/^(?:search|find) (?:in )?(?:google )?drive (?:for )?(.+)$/i)) || (x = tail(/^(?:search|find) (?:my )?(.+?) (?:in|on) (?:my )?google drive$/i))) return { plugin: 'google-drive', op: 'search', input: x }
  if ((x = tail(/^(?:search|find) (?:in )?onedrive (?:for )?(.+)$/i)) || (x = tail(/^(?:search|find) (?:my )?(.+?) (?:in|on) (?:my )?onedrive$/i))) return { plugin: 'onedrive', op: 'search', input: x }
  if ((x = tail(/^search news (?:for |about )?(.+)$/i))) return { plugin: 'news', op: 'search', input: x }
  if (/^(?:how much (?:did i|have i) spen[dt]|what (?:did i|have i) spen[dt]).*\bthis month\b/.test(t)) return { plugin: 'expense-tracking', op: 'month', input: '' }
  if (/^(?:show|list|check|get) (?:me )?(?:my )?(?:recent )?expenses$/.test(t)) return { plugin: 'expense-tracking', op: 'list', input: '' }
  if (/^(?:show|get|check) (?:me )?(?:the )?(?:top )?(?:tech )?(?:news|headlines)$/.test(t)) return { plugin: 'news', op: 'top', input: '' }
  if (/^what(?:'s| is) playing (?:on|in) spotify$/.test(t)) return { plugin: 'spotify', op: 'now', input: '' }
  if (!/\b(show|list|check|get|what|latest|my|kaatu|paaru)\b/.test(t)) return null
  if (/\bgithub\b/.test(t)) return { plugin: 'github', op: /\brepo/.test(t) ? 'repos' : 'commits', input: '' }
  if (/\bgitlab\b/.test(t)) return { plugin: 'gitlab', op: 'projects', input: '' }
  if (/\btodoist\b/.test(t)) return { plugin: 'todoist', op: 'tasks', input: '' }
  if (/\btrello\b/.test(t)) return { plugin: 'trello', op: /\bboards?\b/.test(t) ? 'boards' : 'cards', input: '' }
  if (/\basana\b/.test(t)) return { plugin: 'asana', op: 'tasks', input: '' }
  if (/\bgoogle tasks?\b/.test(t)) return { plugin: 'google-tasks', op: 'tasks', input: '' }
  if (/\bmicrosoft (?:to ?do|tasks?)\b/.test(t)) return { plugin: 'microsoft-to-do', op: 'tasks', input: '' }
  if (/\boutlook\b/.test(t)) return { plugin: 'outlook', op: 'unread', input: '' }
  if (/\bgoogle docs?\b/.test(t)) return { plugin: 'google-docs', op: 'recent', input: '' }
  if (/\bgoogle sheets?\b/.test(t)) return { plugin: 'google-sheets', op: 'recent', input: '' }
  if (/\bgoogle drive\b/.test(t)) return { plugin: 'google-drive', op: 'search', input: '' }
  if (/\bonedrive\b/.test(t)) return { plugin: 'onedrive', op: 'search', input: '' }
  return null
}
