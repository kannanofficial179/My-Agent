/**
 * The plugin catalogue. A "token" plugin defines how to verify a connection and which read / write operations it offers;
 * the assistant and the settings screen work from these definitions, so adding a provider means adding an entry here.
 */
import { request } from './http'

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

const builtin = (id: string, name: string, category: Category, description: string, permissions: string[]): PluginDef => ({ id, name, category, description, permissions, kind: 'builtin', featured: id === 'zoho' || id === 'google' })
const planned = (name: string, category: Category, note: string): PluginDef => ({ id: name.toLowerCase().replace(/[^a-z]+/g, '-'), name, category, description: note, kind: 'planned', note })
const MS = 'Needs a Microsoft sign-in flow that isn’t built yet.'
const GG = 'Needs extra Google permissions that Hobbay doesn’t request yet.'

export const PLUGINS: PluginDef[] = [
  builtin('zoho', 'Zoho Mail', 'Email & chat', 'Unread mail, search and attachments (read-only).', ['Read your mail and download attachments']),
  builtin('google', 'Gmail & Google Calendar', 'Email & chat', 'Unread Gmail and today’s events (read-only).', ['Read your mail headers', 'Read your calendar events']),
  builtin('weather', 'Weather', 'Information', 'Current weather and tomorrow (Open-Meteo).', ['Sends only your city name']),
  builtin('currency', 'Currency', 'Finance', 'Exchange rates (Frankfurter).', ['Sends only the currencies and amount']),
  ...TOKEN_PLUGINS, ...OPEN_PLUGINS,
  planned('Google Tasks', 'Productivity', GG), planned('Microsoft To Do', 'Productivity', MS), planned('Outlook', 'Email & chat', MS), planned('Microsoft Teams', 'Email & chat', MS),
  planned('Slack', 'Email & chat', 'Needs a Slack app and a server to sign in.'), planned('Google Drive', 'Files', GG), planned('Google Docs', 'Files', GG), planned('Google Sheets', 'Files', GG), planned('OneDrive', 'Files', MS),
  planned('Spotify', 'Music', 'Needs a Spotify developer app; playback also needs Premium.'), planned('YouTube Music', 'Music', 'No official API. Hobbay already plays saved YouTube links.'), planned('Apple Music', 'Music', 'Needs a paid Apple developer key.'),
  planned('News', 'Information', 'No news source chosen yet.'), planned('Webhooks', 'AI & automation', 'Not built yet.'), planned('Zapier', 'AI & automation', 'Not built yet.'),
  planned('Expense tracking', 'Finance', 'No provider chosen.'),
]
export const pluginById = (id: string) => PLUGINS.find((p) => p.id === id)
