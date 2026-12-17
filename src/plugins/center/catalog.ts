/**
 * The plugin catalogue. A "token" plugin defines how to verify a connection and which read / write operations it offers;
 * the assistant and the settings screen work from these definitions, so adding a provider means adding an entry here.
 */
import { IntegrationError, request } from './http'

export type Category = 'Productivity' | 'Email & chat' | 'Files' | 'Music' | 'Information' | 'Developer' | 'AI & automation' | 'Finance'
export const CATEGORIES: Category[] = ['Productivity', 'Email & chat', 'Files', 'Music', 'Information', 'Developer', 'AI & automation', 'Finance']

export type Creds = Record<string, string>
export interface Item { title: string; detail?: string; url?: string }
export interface Op {
  id: string; label: string
  /** What the user can say. */
  example: string
  /** Writes need an explicit "yes" before anything is sent. */
  write?: boolean
  run: (c: Creds, input: string) => Promise<Item[]>
}
export interface PluginDef {
  id: string; name: string; category: Category; description: string
  /** token: your own key, stored encrypted. open: no account. builtin: one of the older plugins with its own panel. planned: not built. */
  kind: 'token' | 'open' | 'builtin' | 'planned'
  featured?: boolean
  fields?: { id: string; label: string; secret?: boolean }[]
  permissions?: string[]
  setup?: string[]
  /** Calls the provider and returns the account name. Only success may show "Connected". */
  test?: (c: Creds) => Promise<string>
  ops?: Op[]
  note?: string
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` })
const json = (t: string) => ({ ...bearer(t), 'Content-Type': 'application/json' })
const enc = encodeURIComponent

const gh = <T>(c: Creds, path: string) => request<T>('GitHub', `https://api.github.com${path}`, { headers: { ...bearer(c.token), Accept: 'application/vnd.github+json' } })
const gl = <T>(c: Creds, path: string) => request<T>('GitLab', `https://gitlab.com/api/v4${path}`, { headers: bearer(c.token) })
const trello = <T>(c: Creds, path: string) => request<T>('Trello', `https://api.trello.com/1${path}`, { headers: { Authorization: `OAuth oauth_consumer_key="${c.key}", oauth_token="${c.token}"` } })
const asana = <T>(c: Creds, path: string) => request<{ data: T }>('Asana', `https://app.asana.com/api/1.0${path}`, { headers: bearer(c.token) })
const todoist = <T>(c: Creds, path: string, init?: RequestInit) => request<T>('Todoist', `https://api.todoist.com/api/v1${path}`, { headers: json(c.token), ...init })
const notion = <T>(c: Creds, path: string, init?: RequestInit) => request<T>('Notion', `https://api.notion.com/v1${path}`, { headers: { ...json(c.token), 'Notion-Version': '2022-06-28' }, ...init })
const dropbox = <T>(c: Creds, path: string, body: unknown) => request<T>('Dropbox', `https://api.dropboxapi.com/2${path}`, { method: 'POST', headers: body === null ? bearer(c.token) : json(c.token), body: body === null ? undefined : JSON.stringify(body) })
const telegram = async <T>(c: Creds, method: string, q = '') => (await request<{ result: T }>('Telegram', `https://api.telegram.org/bot${c.token}/${method}${q}`)).result

const token = (label: string) => [{ id: 'token', label, secret: true }]

const TOKEN_PLUGINS: PluginDef[] = [
  { id: 'github', name: 'GitHub', category: 'Developer', kind: 'token', featured: true, description: 'Your repositories and latest commits.', fields: token('Personal access token'),
    permissions: ['See your profile name', 'Read the repositories and commits the token allows'], setup: ['GitHub → Settings → Developer settings → Fine-grained tokens.', 'Give read-only access to “Contents” and “Metadata” for the repositories you want.'],
    test: async (c) => (await gh<{ login: string }>(c, '/user')).login,
    ops: [
      { id: 'commits', label: 'Latest commits', example: 'show my latest github commits', async run(c) { const [r] = await gh<{ full_name: string }[]>(c, '/user/repos?sort=pushed&per_page=1'); if (!r) return []; const list = await gh<{ commit: { message: string; author: { date: string } }; html_url: string }[]>(c, `/repos/${r.full_name}/commits?per_page=5`); return list.map((x) => ({ title: x.commit.message.split('\n')[0], detail: `${r.full_name} · ${x.commit.author.date.slice(0, 10)}`, url: x.html_url })) } },
      { id: 'repos', label: 'Repositories', example: 'show my github repos', async run(c) { return (await gh<{ full_name: string; html_url: string; private: boolean }[]>(c, '/user/repos?sort=pushed&per_page=8')).map((r) => ({ title: r.full_name, detail: r.private ? 'private' : 'public', url: r.html_url })) } },
    ] },
  { id: 'gitlab', name: 'GitLab', category: 'Developer', kind: 'token', description: 'Your projects on gitlab.com.', fields: token('Personal access token'), permissions: ['See your profile name', 'Read your project list'], setup: ['GitLab → Preferences → Access tokens, with the “read_api” scope.'],
    test: async (c) => (await gl<{ username: string }>(c, '/user')).username,
    ops: [{ id: 'projects', label: 'Projects', example: 'show my gitlab projects', async run(c) { return (await gl<{ path_with_namespace: string; web_url: string }[]>(c, '/projects?membership=true&order_by=last_activity_at&per_page=8')).map((p) => ({ title: p.path_with_namespace, url: p.web_url })) } }] },
  { id: 'todoist', name: 'Todoist', category: 'Productivity', kind: 'token', featured: true, description: 'List your Todoist tasks and add new ones.', fields: token('API token'), permissions: ['Read your tasks', 'Add a task, only after you confirm'], setup: ['Todoist → Settings → Integrations → Developer → copy the API token.', 'This token gives full account access; Todoist offers no narrower one.'],
    test: async (c) => { await todoist(c, '/projects?limit=1'); return 'Todoist account' },
    ops: [
      { id: 'tasks', label: 'My tasks', example: 'show my todoist tasks', async run(c) { return (await todoist<{ results: { content: string; due?: { date: string } }[] }>(c, '/tasks?limit=10')).results.map((t) => ({ title: t.content, detail: t.due?.date })) } },
      { id: 'add', label: 'Add a task', example: 'add todoist task buy milk', write: true, async run(c, input) { const t = await todoist<{ content: string }>(c, '/tasks', { method: 'POST', body: JSON.stringify({ content: input }) }); return [{ title: t.content }] } },
    ] },
  { id: 'trello', name: 'Trello', category: 'Productivity', kind: 'token', description: 'Your boards and the cards assigned to you.', fields: [{ id: 'key', label: 'API key' }, { id: 'token', label: 'Token', secret: true }], permissions: ['Read your boards and cards'], setup: ['trello.com/power-ups/admin → create a Power-Up → copy its API key.', 'Use the “Token” link there and allow read access.'],
    test: async (c) => (await trello<{ username: string }>(c, '/members/me?fields=username')).username,
    ops: [
      { id: 'cards', label: 'My cards', example: 'show my trello cards', async run(c) { return (await trello<{ name: string; url: string; due: string | null }[]>(c, '/members/me/cards?fields=name,url,due')).slice(0, 10).map((x) => ({ title: x.name, detail: x.due?.slice(0, 10), url: x.url })) } },
      { id: 'boards', label: 'Boards', example: 'show my trello boards', async run(c) { return (await trello<{ name: string; url: string }[]>(c, '/members/me/boards?fields=name,url')).slice(0, 10).map((x) => ({ title: x.name, url: x.url })) } },
    ] },
  { id: 'asana', name: 'Asana', category: 'Productivity', kind: 'token', description: 'Open tasks assigned to you.', fields: token('Personal access token'), permissions: ['Read your profile and your assigned tasks'], setup: ['Asana developer console → Personal access tokens.', 'This token carries your account’s permissions.'],
    test: async (c) => (await asana<{ name: string }>(c, '/users/me')).data.name,
    ops: [{ id: 'tasks', label: 'My tasks', example: 'show my asana tasks', async run(c) { const w = (await asana<{ workspaces: { gid: string }[] }>(c, '/users/me')).data.workspaces[0]?.gid; if (!w) return []; return (await asana<{ name: string; due_on: string | null }[]>(c, `/tasks?assignee=me&workspace=${w}&completed_since=now&limit=10&opt_fields=name,due_on`)).data.map((t) => ({ title: t.name, detail: t.due_on ?? undefined })) } }] },
  { id: 'notion', name: 'Notion', category: 'Productivity', kind: 'token', description: 'Search pages you shared with your integration.', fields: token('Integration secret'), permissions: ['Search titles of pages you shared with the integration'], setup: ['notion.so/my-integrations → new internal integration (read content only).', 'In Notion, share the pages with that integration.'],
    test: async (c) => (await notion<{ name?: string }>(c, '/users/me')).name ?? 'Notion integration',
    ops: [{ id: 'search', label: 'Search pages', example: 'search notion for budget', async run(c, input) { const r = await notion<{ results: { url: string; properties?: Record<string, { type: string; title?: { plain_text: string }[] }>; title?: { plain_text: string }[] }[] }>(c, '/search', { method: 'POST', body: JSON.stringify({ query: input, page_size: 8 }) }); return r.results.map((p) => ({ title: (p.title ?? Object.values(p.properties ?? {}).find((x) => x.type === 'title')?.title)?.map((x) => x.plain_text).join('') || 'Untitled', url: p.url })) } }] },
  { id: 'dropbox', name: 'Dropbox', category: 'Files', kind: 'token', description: 'Find files by name in your Dropbox.', fields: token('Access token'), permissions: ['See your account name', 'Search file names (no downloading or changing)'], setup: ['dropbox.com/developers → create an app with “account_info.read” and “files.metadata.read”.', 'Generate an access token. Tokens made this way last a few hours.'],
    test: async (c) => (await dropbox<{ name: { display_name: string } }>(c, '/users/get_current_account', null)).name.display_name,
    ops: [{ id: 'search', label: 'Find a file', example: 'find report in dropbox', async run(c, input) { const r = await dropbox<{ matches: { metadata: { metadata: { name: string; path_display: string } } }[] }>(c, '/files/search_v2', { query: input, options: { max_results: 8 } }); return r.matches.map((m) => ({ title: m.metadata.metadata.name, detail: m.metadata.metadata.path_display })) } }] },
  { id: 'telegram', name: 'Telegram bot', category: 'Email & chat', kind: 'token', description: 'Send a message to your own chat through your bot.', fields: [{ id: 'token', label: 'Bot token', secret: true }, { id: 'chat', label: 'Chat ID' }], permissions: ['Send messages as your bot, only after you confirm each one'], setup: ['In Telegram, message @BotFather → /newbot → copy the token.', 'Send your bot any message, then get your chat ID from @userinfobot.'],
    test: async (c) => { const bot = await telegram<{ username: string }>(c, 'getMe'); await telegram(c, 'getChat', `?chat_id=${enc(c.chat)}`); return `@${bot.username}` },
    ops: [{ id: 'send', label: 'Send a message', example: 'send telegram message I am on the way', write: true, async run(c, input) { await telegram(c, 'sendMessage', `?chat_id=${enc(c.chat)}&text=${enc(input)}`); return [{ title: input }] } }] },
]

const OPEN_PLUGINS: PluginDef[] = [
  { id: 'stackoverflow', name: 'Stack Overflow', category: 'Developer', kind: 'open', description: 'Search questions. No account needed.', permissions: ['Sends only your search words'],
    ops: [{ id: 'search', label: 'Search', example: 'search stack overflow for react hooks', async run(_c, input) { const r = await request<{ items: { title: string; link: string; is_answered: boolean }[] }>('Stack Overflow', `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&site=stackoverflow&pagesize=5&q=${enc(input)}`); return r.items.map((q) => ({ title: q.title.replace(/&#39;/g, '’').replace(/&quot;/g, '"').replace(/&amp;/g, '&'), detail: q.is_answered ? 'answered' : 'no accepted answer', url: q.link })) } }] },
  { id: 'maps', name: 'Maps & directions', category: 'Information', kind: 'open', description: 'Opens Google Maps with your destination.', permissions: ['Sends the place name to Google Maps when you open the link'],
    ops: [{ id: 'directions', label: 'Directions', example: 'directions to Marina Beach', async run(_c, input) { return [{ title: `Directions to ${input}`, url: `https://www.google.com/maps/dir/?api=1&destination=${enc(input)}` }] } }] },
]

// ---- Google (your own short-lived access token) --------------------------------------------------------------
const GAPI = (name: string) => <T>(c: Creds, url: string, init?: RequestInit) => request<T>(name, url, { headers: json(c.token), ...init })
const gTasks = GAPI('Google Tasks'); const gDrive = GAPI('Google Drive'); const gSheets = GAPI('Google Sheets')
const gTokenSetup = (api: string, scope: string) => [`Open developers.google.com/oauthplayground and pick the scope ${scope}.`, 'Tap Authorize, then “Exchange authorization code for tokens”, and copy the Access token.', `Make sure the ${api} is enabled for the project. The token lasts about an hour, so paste a new one when it expires.`]
const driveList = (c: Creds, q: string, what: string) => gDrive<{ files: { name: string; webViewLink?: string; modifiedTime?: string }[] }>(c, `https://www.googleapis.com/drive/v3/files?pageSize=8&orderBy=modifiedTime%20desc&fields=files(name,webViewLink,modifiedTime)&q=${enc(q)}`)
  .then((r) => r.files.map((f) => ({ title: f.name, detail: `${what}${f.modifiedTime ? ` · ${f.modifiedTime.slice(0, 10)}` : ''}`, url: f.webViewLink })))
const driveTest = async (c: Creds) => (await gDrive<{ user: { displayName?: string } }>(c, 'https://www.googleapis.com/drive/v3/about?fields=user')).user.displayName ?? 'Google account'
const nameQ = (input: string) => (input.trim() ? ` and name contains '${input.trim().replace(/['\\]/g, '')}'` : '')

// ---- Microsoft Graph (your own short-lived access token) -----------------------------------------------------
const graph = <T>(name: string) => (c: Creds, path: string, init?: RequestInit) => request<T>(name, `https://graph.microsoft.com/v1.0${path}`, { headers: json(c.token), ...init })
const msTokenSetup = (perm: string) => ['Open developer.microsoft.com/graph/graph-explorer and sign in with your Microsoft account.', `Allow the permission ${perm}, then copy the Access token from the “Access token” tab.`, 'The token lasts about an hour, so paste a new one when it expires.']
const msMe = async (c: Creds) => { const m = await graph<{ displayName?: string; userPrincipalName?: string }>('Microsoft')(c, '/me'); return m.displayName ?? m.userPrincipalName ?? 'Microsoft account' }
const msList = async (name: string, c: Creds) => (await graph<{ value: { id: string }[] }>(name)(c, '/me/todo/lists?$top=1')).value[0]

// ---- Messages sent to a webhook address (Slack, Teams, Zapier, your own) --------------------------------------
/** These services give a browser no readable reply, so "sent" means the request left this device. */
async function postHook(name: string, url: string, body: unknown): Promise<void> {
  try { await fetch(url, { method: 'POST', mode: 'no-cors', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(body) }) } catch {
    const off = typeof navigator !== 'undefined' && navigator.onLine === false
    throw new IntegrationError(off ? 'offline' : 'blocked', off ? `You’re offline, so I can’t reach ${name}.` : `I couldn’t reach ${name}. Check the address.`)
  }
}
const hookUrl = (name: string, url: string, host: RegExp) => {
  let u: URL; try { u = new URL(url) } catch { throw new IntegrationError('failed', `That isn’t a web address. Paste the full ${name} URL.`) }
  if (u.protocol !== 'https:' || !host.test(u.hostname)) throw new IntegrationError('failed', `That doesn’t look like a ${name} address.`)
  return u.toString()
}
const TEAMS_HOST = /(\.webhook\.office\.com|\.logic\.azure\.com|\.powerplatform\.com)$/
const hook = (name: string, host: RegExp, field = 'url') => ({
  test: async (c: Creds) => { await postHook(name, hookUrl(name, c[field], host), { text: 'Hobbay is connected.', source: 'hobbay' }); return `${name} channel` },
  run: async (c: Creds, input: string): Promise<Item[]> => { await postHook(name, hookUrl(name, c[field], host), { text: input, source: 'hobbay' }); return [{ title: input, detail: `Sent to ${name}` }] },
})
const teams = hook('Teams', TEAMS_HOST); const slack = hook('Slack', /^hooks\.slack\.com$/); const zapier = hook('Zapier', /^hooks\.zapier\.com$/); const custom = hook('webhook', /./)

// ---- Expenses: kept only on this device -----------------------------------------------------------------------
const EXP = 'hobbay-expenses'
interface Expense { at: number; amount: number; what: string }
const readExp = (): Expense[] => { try { return (JSON.parse(localStorage.getItem(EXP) ?? '[]') as Expense[]).filter((e) => Number.isFinite(e.amount)) } catch { return [] } }
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const clean = (s: string) => s.replace(/&#39;/g, '’').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
type Hit = { title: string; url: string | null; objectID: string; points: number }
const hnItems = (hits: Hit[]): Item[] => hits.filter((h) => h.title).map((h) => ({ title: h.title, detail: `${h.points} points`, url: h.url ?? `https://news.ycombinator.com/item?id=${h.objectID}` }))

const MORE_PLUGINS: PluginDef[] = [
  { id: 'google-tasks', name: 'Google Tasks', category: 'Productivity', kind: 'token', description: 'List your Google Tasks and add new ones.', fields: token('Google access token'), permissions: ['Read your task lists', 'Add a task, only after you confirm'], setup: gTokenSetup('Google Tasks API', 'https://www.googleapis.com/auth/tasks'),
    test: async (c) => { await gTasks(c, 'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=1'); return 'Google Tasks' },
    ops: [
      { id: 'tasks', label: 'My tasks', example: 'show my google tasks', async run(c) { const r = await gTasks<{ items?: { title: string; due?: string }[] }>(c, 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks?showCompleted=false&maxResults=10'); return (r.items ?? []).filter((t) => t.title).map((t) => ({ title: t.title, detail: t.due?.slice(0, 10) })) } },
      { id: 'add', label: 'Add a task', example: 'add google task buy milk', write: true, async run(c, input) { const t = await gTasks<{ title: string }>(c, 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks', { method: 'POST', body: JSON.stringify({ title: input }) }); return [{ title: t.title }] } },
    ] },
  { id: 'google-drive', name: 'Google Drive', category: 'Files', kind: 'token', description: 'Find files by name in your Drive.', fields: token('Google access token'), permissions: ['See your name', 'Search file names (no downloading or changing)'], setup: gTokenSetup('Google Drive API', 'https://www.googleapis.com/auth/drive.metadata.readonly'),
    test: driveTest,
    ops: [{ id: 'search', label: 'Find a file', example: 'find report in google drive', run: (c, input) => driveList(c, `trashed=false${nameQ(input)}`, 'file') }] },
  { id: 'google-docs', name: 'Google Docs', category: 'Files', kind: 'token', description: 'Your recent documents.', fields: token('Google access token'), permissions: ['See your name', 'List document titles (no reading or changing)'], setup: gTokenSetup('Google Drive API', 'https://www.googleapis.com/auth/drive.metadata.readonly'),
    test: driveTest,
    ops: [{ id: 'recent', label: 'Recent documents', example: 'show my google docs', run: (c, input) => driveList(c, `mimeType='application/vnd.google-apps.document' and trashed=false${nameQ(input)}`, 'document') }] },
  { id: 'google-sheets', name: 'Google Sheets', category: 'Files', kind: 'token', description: 'Your spreadsheets, and read a range of cells.', fields: token('Google access token'), permissions: ['See your name', 'List spreadsheet titles', 'Read the cells you ask for (never changes anything)'], setup: gTokenSetup('Google Drive API and Google Sheets API', 'https://www.googleapis.com/auth/drive.metadata.readonly and https://www.googleapis.com/auth/spreadsheets.readonly'),
    test: driveTest,
    ops: [
      { id: 'recent', label: 'My spreadsheets', example: 'show my google sheets', run: (c, input) => driveList(c, `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false${nameQ(input)}`, 'spreadsheet') },
      { id: 'read', label: 'Read cells', example: 'read google sheet SPREADSHEET_ID Sheet1!A1:C5', async run(c, input) { const [id, ...r] = input.trim().split(/\s+/); if (!id || !r.length) throw new IntegrationError('failed', 'Say the spreadsheet id and a range, like “1AbC… Sheet1!A1:C5”.'); const v = await gSheets<{ values?: string[][] }>(c, `https://sheets.googleapis.com/v4/spreadsheets/${enc(id)}/values/${enc(r.join(' '))}`); return (v.values ?? []).slice(0, 15).map((row) => ({ title: row.join(' · ') || '(empty row)' })) } },
    ] },
  { id: 'microsoft-to-do', name: 'Microsoft To Do', category: 'Productivity', kind: 'token', description: 'List your Microsoft To Do tasks and add new ones.', fields: token('Microsoft access token'), permissions: ['See your name', 'Read your tasks', 'Add a task, only after you confirm'], setup: msTokenSetup('Tasks.ReadWrite'),
    test: msMe,
    ops: [
      { id: 'tasks', label: 'My tasks', example: 'show my microsoft to do tasks', async run(c) { const l = await msList('Microsoft To Do', c); if (!l) return []; return (await graph<{ value: { title: string; dueDateTime?: { dateTime: string } }[] }>('Microsoft To Do')(c, `/me/todo/lists/${l.id}/tasks?$filter=status%20ne%20'completed'&$top=10`)).value.map((t) => ({ title: t.title, detail: t.dueDateTime?.dateTime.slice(0, 10) })) } },
      { id: 'add', label: 'Add a task', example: 'add microsoft task buy milk', write: true, async run(c, input) { const l = await msList('Microsoft To Do', c); if (!l) throw new IntegrationError('failed', 'You have no task list in Microsoft To Do yet.'); const t = await graph<{ title: string }>('Microsoft To Do')(c, `/me/todo/lists/${l.id}/tasks`, { method: 'POST', body: JSON.stringify({ title: input }) }); return [{ title: t.title }] } },
    ] },
  { id: 'outlook', name: 'Outlook', category: 'Email & chat', kind: 'token', description: 'Your unread Outlook mail (sender and subject only).', fields: token('Microsoft access token'), permissions: ['See your name', 'Read sender and subject of unread mail'], setup: msTokenSetup('Mail.Read'),
    test: msMe,
    ops: [{ id: 'unread', label: 'Unread mail', example: 'show my outlook mail', async run(c) { return (await graph<{ value: { subject: string; from?: { emailAddress: { name?: string; address: string } }; receivedDateTime: string; webLink: string }[] }>('Outlook')(c, '/me/mailFolders/inbox/messages?$filter=isRead%20eq%20false&$top=8&$select=subject,from,receivedDateTime,webLink')).value.map((m) => ({ title: m.subject || '(no subject)', detail: `${m.from?.emailAddress.name ?? m.from?.emailAddress.address ?? 'unknown'} · ${m.receivedDateTime.slice(0, 10)}`, url: m.webLink })) } }] },
  { id: 'onedrive', name: 'OneDrive', category: 'Files', kind: 'token', description: 'Find files by name in your OneDrive.', fields: token('Microsoft access token'), permissions: ['See your name', 'Search file names (no downloading or changing)'], setup: msTokenSetup('Files.Read'),
    test: msMe,
    ops: [{ id: 'search', label: 'Find a file', example: 'find report in onedrive', async run(c, input) { return (await graph<{ value: { name: string; webUrl: string; lastModifiedDateTime?: string }[] }>('OneDrive')(c, `/me/drive/root/search(q='${enc(input.replace(/'/g, ''))}')?$top=8&$select=name,webUrl,lastModifiedDateTime`)).value.map((f) => ({ title: f.name, detail: f.lastModifiedDateTime?.slice(0, 10), url: f.webUrl })) } }] },
  { id: 'microsoft-teams', name: 'Microsoft Teams', category: 'Email & chat', kind: 'token', description: 'Send a message to a Teams channel through a webhook.', fields: [{ id: 'url', label: 'Webhook URL', secret: true }], permissions: ['Post messages to that one channel, only after you confirm each one'], setup: ['In Teams, open the channel → ••• → Workflows → “Post to a channel when a webhook request is received”.', 'Copy the web address it gives you and paste it here. Connecting sends one test message.'],
    test: teams.test, ops: [{ id: 'send', label: 'Send a message', example: 'send teams message meeting moved to 4', write: true, run: teams.run }] },
  { id: 'slack', name: 'Slack', category: 'Email & chat', kind: 'token', description: 'Send a message to a Slack channel through an incoming webhook.', fields: [{ id: 'url', label: 'Incoming webhook URL', secret: true }], permissions: ['Post messages to that one channel, only after you confirm each one'], setup: ['api.slack.com/apps → Create app → Incoming Webhooks → switch on → Add new webhook to workspace.', 'Copy the webhook URL and paste it here. Connecting sends one test message.'],
    test: slack.test, ops: [{ id: 'send', label: 'Send a message', example: 'send slack message standup in 5', write: true, run: slack.run }] },
  { id: 'spotify', name: 'Spotify', category: 'Music', kind: 'token', description: 'Search Spotify and see what is playing.', fields: token('Spotify access token'), permissions: ['See your profile name', 'Search tracks', 'See the track playing now (no playback control)'], setup: ['developer.spotify.com → open your app’s dashboard, or use the Web API console, and generate a token with user-read-currently-playing.', 'It lasts about an hour. Playback control is not offered.'],
    test: async (c) => (await request<{ display_name?: string }>('Spotify', 'https://api.spotify.com/v1/me', { headers: bearer(c.token) })).display_name ?? 'Spotify account',
    ops: [
      { id: 'search', label: 'Search songs', example: 'search spotify for lofi', async run(c, input) { return (await request<{ tracks: { items: { name: string; artists: { name: string }[]; external_urls: { spotify: string } }[] } }>('Spotify', `https://api.spotify.com/v1/search?type=track&limit=6&q=${enc(input)}`, { headers: bearer(c.token) })).tracks.items.map((t) => ({ title: t.name, detail: t.artists.map((a) => a.name).join(', '), url: t.external_urls.spotify })) } },
      { id: 'now', label: 'Playing now', example: 'what is playing on spotify', async run(c) {
        const r = await fetch('https://api.spotify.com/v1/me/player/currently-playing', { headers: bearer(c.token), referrerPolicy: 'no-referrer' }).catch(() => null)
        if (!r) throw new IntegrationError('blocked', 'I couldn’t reach Spotify right now.')
        if (r.status === 204) return []
        if (r.status === 401) throw new IntegrationError('expired', 'Spotify rejected the token (expired or wrong). Reconnect it in Settings → Plugins.')
        if (r.status === 403) throw new IntegrationError('denied', 'The token needs the user-read-currently-playing permission.')
        if (!r.ok) throw new IntegrationError('failed', `Spotify answered with an error (${r.status}).`)
        const j = (await r.json()) as { item?: { name: string; artists: { name: string }[]; external_urls: { spotify: string } } }
        return j.item ? [{ title: j.item.name, detail: j.item.artists.map((a) => a.name).join(', '), url: j.item.external_urls.spotify }] : []
      } },
    ] },
  { id: 'youtube-music', name: 'YouTube Music', category: 'Music', kind: 'token', description: 'Search songs on YouTube and open them in YouTube Music.', fields: token('YouTube Data API key'), permissions: ['Sends only your search words with your own API key'], setup: ['console.cloud.google.com → enable “YouTube Data API v3” → Credentials → Create API key.', 'There is no official YouTube Music API, so results come from YouTube’s music category.'],
    test: async (c) => { await request('YouTube', `https://www.googleapis.com/youtube/v3/videos?part=id&chart=mostPopular&maxResults=1&key=${enc(c.token)}`); return 'YouTube API key' },
    ops: [{ id: 'search', label: 'Search songs', example: 'search youtube music for arijit singh', async run(c, input) { return (await request<{ items: { id: { videoId: string }; snippet: { title: string; channelTitle: string } }[] }>('YouTube', `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=6&q=${enc(input)}&key=${enc(c.token)}`)).items.map((v) => ({ title: clean(v.snippet.title), detail: v.snippet.channelTitle, url: `https://music.youtube.com/watch?v=${v.id.videoId}` })) } }] },
  { id: 'apple-music', name: 'Apple Music', category: 'Music', kind: 'token', description: 'Search the Apple Music catalogue.', fields: [{ id: 'token', label: 'Developer token (JWT)', secret: true }, { id: 'store', label: 'Storefront (us, in, gb…)' }], permissions: ['Sends only your search words with your own developer token'], setup: ['developer.apple.com → Certificates, IDs & Profiles → Keys → create a MusicKit key.', 'Sign a developer token (JWT) with that key and paste it here. This needs a paid Apple Developer account.'],
    test: async (c) => { await request('Apple Music', `https://api.music.apple.com/v1/catalog/${enc(c.store.toLowerCase())}/search?term=a&limit=1&types=songs`, { headers: bearer(c.token) }); return `Apple Music · ${c.store.toLowerCase()}` },
    ops: [{ id: 'search', label: 'Search songs', example: 'search apple music for lofi', async run(c, input) { return (await request<{ results: { songs?: { data: { attributes: { name: string; artistName: string; url: string } }[] } } }>('Apple Music', `https://api.music.apple.com/v1/catalog/${enc(c.store.toLowerCase())}/search?term=${enc(input)}&limit=6&types=songs`, { headers: bearer(c.token) })).results.songs?.data.map((s) => ({ title: s.attributes.name, detail: s.attributes.artistName, url: s.attributes.url })) ?? [] } }] },
  { id: 'webhooks', name: 'Webhooks', category: 'AI & automation', kind: 'token', description: 'Send a message to any web address you own.', fields: [{ id: 'url', label: 'Webhook URL', secret: true }], permissions: ['Posts the message you confirm to that one address'], setup: ['Paste any https:// address that accepts a POST (your own server, n8n, Make, IFTTT, Home Assistant…).', 'Connecting sends one test message: {"text":"Hobbay is connected."}.'],
    test: async (c) => { await custom.test(c); return new URL(c.url).hostname }, ops: [{ id: 'send', label: 'Send a message', example: 'send webhook message lights off', write: true, run: custom.run }] },
  { id: 'zapier', name: 'Zapier', category: 'AI & automation', kind: 'token', description: 'Start one of your Zaps with a message.', fields: [{ id: 'url', label: 'Catch Hook URL', secret: true }], permissions: ['Starts that one Zap with the message you confirm'], setup: ['In Zapier, make a Zap that starts with “Webhooks by Zapier → Catch Hook”.', 'Copy its custom webhook URL and paste it here. Connecting sends one test message.'],
    test: zapier.test, ops: [{ id: 'send', label: 'Start my Zap', example: 'send zapier message new lead', write: true, run: zapier.run }] },
]

const LOCAL_PLUGINS: PluginDef[] = [
  { id: 'news', name: 'News', category: 'Information', kind: 'open', description: 'Top tech headlines from Hacker News. No account needed.', permissions: ['Sends only your search words'],
    ops: [
      { id: 'top', label: 'Top headlines', example: 'show me the news', async run() { return hnItems((await request<{ hits: Hit[] }>('Hacker News', 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=8')).hits) } },
      { id: 'search', label: 'Search news', example: 'search news for chips', async run(_c, input) { return hnItems((await request<{ hits: Hit[] }>('Hacker News', `https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=8&query=${enc(input)}`)).hits) } },
    ] },
  { id: 'expense-tracking', name: 'Expense tracking', category: 'Finance', kind: 'open', description: 'Note what you spend and see your month. Stays on this device.', permissions: ['Saves only on this device; nothing is sent anywhere'],
    ops: [
      { id: 'add', label: 'Add an expense', example: 'add expense 250 lunch', async run(_c, input) {
        const m = input.trim().match(/^[^\d-]*(\d+(?:[.,]\d+)?)\s*(.*)$/); if (!m) throw new IntegrationError('failed', 'Say an amount and what it was for, like “250 lunch”.')
        const amount = Number(m[1].replace(',', '.')); const what = m[2].trim() || 'expense'
        localStorage.setItem(EXP, JSON.stringify([{ at: Date.now(), amount, what }, ...readExp()].slice(0, 2000))); return [{ title: `${money(amount)} · ${what}`, detail: 'Saved' }]
      } },
      { id: 'list', label: 'Recent expenses', example: 'show my expenses', async run() { return readExp().slice(0, 10).map((e) => ({ title: `${money(e.amount)} · ${e.what}`, detail: new Date(e.at).toLocaleDateString() })) } },
      { id: 'month', label: 'This month', example: 'how much did I spend this month', async run() { const d = new Date(); const first = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); const m = readExp().filter((e) => e.at >= first); return [{ title: `${money(m.reduce((s, e) => s + e.amount, 0))} spent this month`, detail: `${m.length} ${m.length === 1 ? 'entry' : 'entries'}` }] } },
    ] },
]

const builtin = (id: string, name: string, category: Category, description: string, permissions: string[]): PluginDef => ({ id, name, category, description, permissions, kind: 'builtin', featured: id === 'zoho' || id === 'google' })

export const PLUGINS: PluginDef[] = [
  builtin('zoho', 'Zoho Mail', 'Email & chat', 'Unread mail, search and attachments (read-only).', ['Read your mail and download attachments']),
  builtin('google', 'Gmail & Google Calendar', 'Email & chat', 'Unread Gmail and today’s events (read-only).', ['Read your mail headers', 'Read your calendar events']),
  builtin('weather', 'Weather', 'Information', 'Current weather and tomorrow (Open-Meteo).', ['Sends only your city name']),
  builtin('currency', 'Currency', 'Finance', 'Exchange rates (Frankfurter).', ['Sends only the currencies and amount']),
  ...TOKEN_PLUGINS, ...MORE_PLUGINS, ...OPEN_PLUGINS, ...LOCAL_PLUGINS,
]
export const pluginById = (id: string) => PLUGINS.find((p) => p.id === id)
