import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acceptToken, authUrl, disconnect, fetchUnread, isConnected, loadZoho, parseCallback, patchZoho, redirectUri, SCOPES, ZohoError } from './zoho'
import { parseMail } from '@/agent/pluginFlow'
import { handleMessage } from '@/agent/dialogue'
import { dropContextCache } from '@/agent/context'
import { ALL_ACTIONS } from '@/agent/actions/registry'

const json = (data: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } }))
const MAILS = { data: [
  { messageId: '1', subject: 'Invoice for December', sender: 'Billing &lt;bill@acme.com&gt;', summary: '<p>Please find your invoice</p>', receivedTime: '1796600000000' },
  { messageId: '2', subject: '', fromAddress: 'ravi@x.in', summary: 'hi', receivedTime: '1796590000000' },
] }
let calls: string[] = []
function mockZoho(over: Partial<Record<'accounts' | 'messages', () => Promise<Response>>> = {}) {
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
    url = decodeURIComponent(url); calls.push(`${url}|${(init?.headers as Record<string, string>)?.Authorization}`)
    if (url.includes('/messages/view')) return (over.messages ?? (() => json(MAILS)))()
    return (over.accounts ?? (() => json({ data: [{ accountId: '555', primaryEmailAddress: 'me@zoho.in' }] })))()
  }))
}
beforeEach(() => { localStorage.clear(); calls = []; dropContextCache(); Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }) })
afterEach(() => { vi.unstubAllGlobals() })

describe('Zoho Mail plugin', () => {
  it('builds a read-only sign-in address for the chosen data centre', () => {
    const u = new URL(authUrl({ enabled: true, clientId: ' 1000.ABC ', dc: 'in' }))
    expect(u.host).toBe('accounts.zoho.in'); expect(u.searchParams.get('client_id')).toBe('1000.ABC'); expect(u.searchParams.get('response_type')).toBe('token')
    expect(u.searchParams.get('scope')).toBe(SCOPES); expect(SCOPES).not.toMatch(/send|delete|UPDATE|CREATE/i); expect(u.searchParams.get('redirect_uri')).toBe(redirectUri())
  })
  it('reads the token from the redirect and reports errors', () => {
    expect(parseCallback('#access_token=abc&expires_in=3600&token_type=Bearer')).toEqual({ token: 'abc', expiresIn: 3600 }); expect(parseCallback('#error=access_denied')).toEqual({ error: 'access_denied' })
  })
  it('is off by default and refuses to fetch until enabled, connected and not expired', async () => {
    expect(loadZoho().enabled).toBe(false); await expect(fetchUnread()).rejects.toMatchObject({ code: 'not-enabled' })
    patchZoho({ enabled: true }); await expect(fetchUnread()).rejects.toMatchObject({ code: 'not-connected' })
    patchZoho({ token: 't', expiresAt: Date.now() - 1000 }); await expect(fetchUnread()).rejects.toMatchObject({ code: 'expired' }); expect(calls).toEqual([])
  })
  it('fetches the account once, then the newest unread mail, with the token only sent to Zoho', async () => {
    acceptToken('tok', 3600); mockZoho(); const r = await fetchUnread(5)
    expect(r.email).toBe('me@zoho.in'); expect(r.items).toHaveLength(2); expect(r.items[0]).toMatchObject({ subject: 'Invoice for December', from: 'Billing <bill@acme.com>', summary: 'Please find your invoice' }); expect(r.items[1].subject).toBe('(no subject)')
    expect(calls.every((c) => c.includes('/api/zoho?dc=in&p=/accounts') && c.endsWith('|Zoho-oauthtoken tok'))).toBe(true); expect(calls[1]).toContain('p=/accounts/555/messages/view?status=unread&limit=5')
    await fetchUnread(); expect(calls.filter((c) => c.includes('p=/accounts|')).length).toBe(1)    // account id remembered
  })
  it('turns Zoho failures into honest messages', async () => {
    acceptToken('tok', 3600); mockZoho({ accounts: () => json({}, 401) }); await expect(fetchUnread()).rejects.toMatchObject({ code: 'expired' })
    mockZoho({ accounts: () => json({}, 403) }); await expect(fetchUnread()).rejects.toMatchObject({ code: 'denied' })
    mockZoho({ accounts: () => json({}, 500) }); await expect(fetchUnread()).rejects.toMatchObject({ code: 'failed' })
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))); await expect(fetchUnread()).rejects.toMatchObject({ code: 'blocked' })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }); await expect(fetchUnread()).rejects.toThrow(/offline/)
  })
  it('disconnect removes the token but keeps the settings', () => { acceptToken('tok', 3600); patchZoho({ clientId: 'c' }); expect(isConnected()).toBe(true); disconnect(); expect(isConnected()).toBe(false); expect(loadZoho().clientId).toBe('c'); expect(loadZoho().token).toBeUndefined() })
})

describe('asking the assistant about mail', () => {
  it.each(['Any new mails?', 'check my email', 'new mail vandhucha?', 'mail irukka paaru', 'show unread emails', 'check my zoho inbox'])('%s → mail request', (t) => expect(parseMail(t)).not.toBeNull())
  it.each(['send a mail to Ravi', 'remind me to check mail at 5 PM', 'write an email', 'play mail theme song', 'delete my emails'])('%s → not a mail read', (t) => expect(parseMail(t)).toBeNull())
  it('"3 new mails" asks for three', () => expect(parseMail('show my 3 latest mails')).toEqual({ limit: 3 }))
  it('is a real registered action', () => expect(ALL_ACTIONS.map((a) => a.name)).toContain('checkNewMail'))
  it('without the plugin, the bot says how to connect it — it does not make up mail', async () => {
    const r = await handleMessage('Any new mails?', { now: new Date(2026, 11, 7, 10, 0) }); expect(r.ok).toBe(false); expect(r.text).toMatch(/Settings → Plugins/); expect(r.text).not.toMatch(/unread mail/i)
  })
  it('with the plugin connected, it lists the real unread mails', async () => {
    acceptToken('tok', 3600); mockZoho(); const r = await handleMessage('Any new mails?', { now: new Date(2026, 11, 7, 10, 0) })
    expect(r.ok).toBe(true); expect(r.text).toMatch(/me@zoho\.in/); expect(r.text).toMatch(/Invoice for December/); expect(r.text).toMatch(/\(no subject\)/)
  })
  it('an expired sign-in is reported, not hidden', async () => { acceptToken('tok', 3600); patchZoho({ expiresAt: Date.now() - 1 }); const r = await handleMessage('check my email', { now: new Date(2026, 11, 7, 10, 0) }); expect(r.ok).toBe(false); expect(r.text).toMatch(/expired/i) })
  it('a blocked browser request is explained', async () => { acceptToken('tok', 3600); vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('x')))); const r = await handleMessage('any new mails', { now: new Date(2026, 11, 7, 10, 0) }); expect(r.ok).toBe(false); expect(r.text).toMatch(/could not reach Zoho Mail/i) })
})
void ZohoError

describe('latest mail from a sender, with attachments', () => {
  const SEARCH = { data: [{ messageId: 'old', folderId: 'f1', subject: 'Old plan', sender: 'Nutristinst', receivedTime: '1000', hasAttachment: '0' }, { messageId: 'm9', folderId: 'f1', subject: 'Your diet plan', sender: 'Nutristinst &lt;care@nutristinst.in&gt;', receivedTime: '1796600000000', hasAttachment: '1' }] }
  function mockMail(extra: Record<string, () => Promise<Response>> = {}) {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      url = decodeURIComponent(url); calls.push(url)
      const routes: Record<string, () => Promise<Response>> = {
        '/messages/search': () => json(SEARCH), '/content': () => json({ data: { content: '<div>Hi,<br>Please find your <b>diet plan</b> attached.</div>' } }),
        '/attachmentinfo': () => json({ data: { attachments: [{ attachmentId: 'a1', attachmentName: 'plan.pdf', attachmentSize: 20480 }] } }),
        '/attachments/a1': () => Promise.resolve(new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'application/pdf' } })),
        '/accounts': () => json({ data: [{ accountId: '555', primaryEmailAddress: 'me@zoho.in' }] }), ...extra }
      const k = Object.keys(routes).sort((a, b) => b.length - a.length).find((r) => (r === '/accounts' ? /\/accounts$/.test(url) : url.includes(r))); return k ? routes[k]() : json({}, 404)
    }))
  }
  it('finds the newest message from the sender and returns text + attachment list', async () => {
    const { fetchLatestFrom } = await import('./zoho'); acceptToken('tok', 3600); patchZoho({ accountId: '555' }); mockMail()
    const m = (await fetchLatestFrom('nutristinst'))!
    expect(m).toMatchObject({ id: 'm9', subject: 'Your diet plan', matchedBy: 'sender', body: 'Hi, Please find your diet plan attached.' }); expect(m.attachments).toEqual([{ id: 'a1', name: 'plan.pdf', size: 20480 }])
    expect(calls.some((c) => decodeURIComponent(c).includes('searchKey=sender:nutristinst'))).toBe(true); expect(calls.some((c) => c.includes('/folders/f1/messages/m9/attachmentinfo'))).toBe(true)
  })
  it('falls back to a wider search, and says so; no result at all → null', async () => {
    const { fetchLatestFrom } = await import('./zoho'); acceptToken('tok', 3600); patchZoho({ accountId: '555' })
    mockMail({ '/messages/search': (() => { let n = 0; return () => (n++ === 0 ? json({ data: [] }) : json(SEARCH)) })() }); expect((await fetchLatestFrom('diet'))!.matchedBy).toBe('anywhere')
    mockMail({ '/messages/search': () => json({ data: [] }) }); expect(await fetchLatestFrom('nobody')).toBeNull()
  })
  it('assistant: "last message from nutristinst with attachment" shows the mail and a downloadable attachment card', async () => {
    acceptToken('tok', 3600); patchZoho({ accountId: '555' }); mockMail()
    const r = await handleMessage('show me the last message from nutristinst with attachment', { now: new Date(2026, 11, 7, 10, 0) })
    expect(r.ok).toBe(true); expect(r.text).toMatch(/Subject: Your diet plan/); expect(r.text).toMatch(/diet plan attached/); expect(r.text).toMatch(/1 attachment: plan\.pdf/)
    expect(r.cards?.[0].attachments).toEqual([{ name: 'plan.pdf', size: 20480, ref: 'f1|m9|a1|plan.pdf' }])
  })
  it('says honestly when there is no mail from that sender', async () => {
    acceptToken('tok', 3600); patchZoho({ accountId: '555' }); mockMail({ '/messages/search': () => json({ data: [] }) }); const r = await handleMessage('latest mail from nobody', { now: new Date(2026, 11, 7, 10, 0) })
    expect(r.ok).toBe(true); expect(r.text).toMatch(/couldn’t find any mail from “nobody”/)
  })
  it('downloading an attachment fetches the file through the relay and saves it', async () => {
    const { downloadAttachment } = await import('./zoho'); acceptToken('tok', 3600); patchZoho({ accountId: '555' }); mockMail()
    const created: Blob[] = []; vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { created.push(b); return 'blob:x' }, revokeObjectURL: () => {} }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const r = await downloadAttachment('f1|m9|a1|plan.pdf'); expect(r).toEqual({ ok: true, name: 'plan.pdf' }); expect(created[0].size).toBe(3); expect(click).toHaveBeenCalled(); expect(calls.some((c) => c.includes('/folders/f1/messages/m9/attachments/a1'))).toBe(true)
    expect((await downloadAttachment('bad')).ok).toBe(false); click.mockRestore()
  })
  it('an expired sign-in or a Zoho error is shown on the attachment, not hidden', async () => {
    const { downloadAttachment } = await import('./zoho'); acceptToken('tok', 3600); patchZoho({ accountId: '555' }); mockMail({ '/attachments/a1': () => json({}, 401) })
    expect(await downloadAttachment('f1|m9|a1|plan.pdf')).toMatchObject({ ok: false, error: expect.stringMatching(/expired/i) })
  })
  it('understands the phrasings and does not hijack other requests', async () => {
    const { parseMailFrom } = await import('@/agent/pluginFlow')
    expect(parseMailFrom('last message from nutristinst')).toEqual({ from: 'nutristinst', generic: true }); expect(parseMailFrom('Show last mail from Nutristinst with attachments please')).toEqual({ from: 'nutristinst', generic: false })
    expect(parseMailFrom('nutristinst oda last mail kaattu')).toEqual({ from: 'nutristinst', generic: false }); expect(parseMailFrom('latest email from care@nutri.in and attachment')?.from).toBe('care@nutri.in')
    for (const s of ['send a mail from me to Ravi', 'play last song from Anirudh', 'remind me about the last message from mom']) expect(parseMailFrom(s), s).toBeNull()
    expect((await import('@/agent/pluginFlow')).route('last message from mom')).toBeNull()      // "message" alone is not treated as mail unless the Zoho plugin is on
  })
})

describe('Thanglish wording for mail', () => {
  it('"any new mails thanglish la explain pannu" answers in Thanglish', async () => {
    const { route } = await import('@/agent/pluginFlow')
    expect(route('any new mails thanglish la explain pannu')?.params).toMatchObject({ thanglish: true })
    expect(route('any new mails')?.params).toMatchObject({ thanglish: false })
    acceptToken('tok', 3600); patchZoho({ accountId: '555' })
    vi.stubGlobal('fetch', vi.fn(() => json({ data: [{ messageId: 'u1', folderId: 'f1', subject: 'Hello', sender: 'Ravi', receivedTime: '1796600000000' }] })))
    const r = await handleMessage('any new mails thanglish la explain pannu', { now: new Date(2026, 11, 7, 10, 0) })
    expect(r.ok).toBe(true); expect(r.text).toMatch(/padikkaadha mail irukku/)
  })
})
