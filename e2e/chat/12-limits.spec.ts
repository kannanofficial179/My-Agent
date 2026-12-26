import type { Page } from '@playwright/test'
import { bobo, expect, full, items, note, say, setting, shot, test } from './kit'
const fill = (p: Page, stores: Record<string, unknown[]>) => p.evaluate((x) => new Promise<void>((res, rej) => { const o = indexedDB.open('grandmaster-ai'); o.onsuccess = () => { const t = o.result.transaction(Object.keys(x), 'readwrite'); for (const [s, l] of Object.entries(x)) for (const v of l) t.objectStore(s).put(v); t.oncomplete = () => { o.result.close(); res() }; t.onerror = () => rej(t.error) } }), stores)
const T = Date.now() - 86_400_000 * 3

test('another account’s chats and files are never shown', async ({ ready: p }) => {
  await fill(p, { conversations: [{ id: 'x1', title: 'Someone else’s chat', createdAt: T, updatedAt: T, owner: 'other-user' }], messages: [{ id: 'xm', conversationId: 'x1', role: 'user', text: 'zebra secret', at: T }], chatFiles: [{ id: 'xf', conversationId: 'x1', owner: 'other-user', origin: 'upload', name: 'Secret_Deadline.txt', mime: 'text/plain', size: 9, kind: 'txt', hash: 'h', status: 'ready', at: T, content: { blocks: [{ text: 'The deadline is 1 May 2031.', ref: 'line 1' }], warnings: [], chars: 27 } }] })
  await p.reload(); await full(p); await expect(items(p)).not.toContainText('Someone else'); await p.getByLabel('Search chats').fill('zebra'); await expect(items(p)).toContainText('No chat has'); await p.getByLabel('Search chats').fill(''); expect(await say(p, 'What was the deadline in the previous document?')).not.toContain('2031'); await p.getByLabel('Add files and more').click(); await p.getByRole('menuitem', { name: 'Add from Hobbay files' }).click(); await expect(p.getByRole('dialog').filter({ hasText: 'Add from Hobbay' })).not.toContainText('Secret_Deadline')
})
test('history switched off: nothing is kept', async ({ ready: p }) => { await setting(p, { agentHistory: false }); await p.reload(); await full(p); expect(await say(p, 'What is the deadline?', 'Garden_Notes.txt')).toContain('5 February 2027'); await expect(p.getByText('Not saved')).toBeVisible(); await p.reload(); await expect(p.getByTestId('workspace')).toBeVisible(); await expect(p.getByTestId('user-message')).toHaveCount(0); await expect(items(p).getByRole('listitem')).toHaveCount(0) })
test('a very long chat and hundreds of chats stay quick', async ({ ready: p }) => {
  const conv = Array.from({ length: 400 }, (_, i) => ({ id: `c${i}`, title: `Chat number ${i}`, createdAt: T - i * 6e6, updatedAt: T - i * 6e6 })); conv[0].updatedAt = Date.now()
  await fill(p, { conversations: conv, messages: Array.from({ length: 1500 }, (_, i) => ({ id: `m${String(i).padStart(5, '0')}`, conversationId: 'c0', role: i % 2 ? 'assistant' : 'user', text: `Message ${i}: ${'some words about the plan '.repeat(8)}`, at: T + i * 1000 })) }); await p.reload(); await p.getByTestId('greeting').waitFor()
  // being ready for offline use is only listed under the bell: it must never pop up over a button
  await p.waitForTimeout(3000); await expect(p.getByText('Ready for offline use')).toHaveCount(0)
  const t0 = Date.now(); await full(p); await expect(p.getByText('Message 1499:')).toBeVisible(); const open = Date.now() - t0; const nodes = await p.getByTestId('user-message').count(); const t1 = Date.now(); await p.getByLabel('Message the assistant').pressSequentially('typing in a long chat', { delay: 0 }); const typing = Date.now() - t1; const t2 = Date.now(); await p.getByLabel('Search chats').fill('Message 1234'); await expect(p.getByRole('region', { name: 'Search results' }).getByRole('listitem')).toHaveCount(1, { timeout: 15_000 }); const search = Date.now() - t2; const t3 = Date.now(); await p.getByLabel('Message the assistant').fill(''); await p.getByLabel('Message the assistant').fill('What is 12 times 3?'); await p.getByLabel('Send message').click(); await expect(bobo(p)).toContainText('= 36'); const answer = Date.now() - t3
  note('12-speed', { messages: 1500, chats: 400, openMs: open, drawnUserMessages: nodes, type21LettersMs: typing, searchAllMs: search, answerMs: answer }); expect(open).toBeLessThan(5000); expect(nodes).toBeLessThan(120); expect(typing).toBeLessThan(3000)
})
test.describe('without a connection', () => {
  test.use({ okErrors: [/Failed to load resource|ERR_INTERNET|net::/] })
  test('files are still read and documents still made', async ({ ready: p, context }) => {
    test.setTimeout(80_000)
    await p.evaluate(() => navigator.serviceWorker.ready.then(() => undefined)); await p.waitForTimeout(3000); await p.reload(); await p.getByTestId('greeting').waitFor(); await context.setOffline(true); await p.reload(); await full(p); await shot(p, '12-offline')
    expect(await say(p, 'What is the deadline?', 'Project_Report_A.pdf')).toContain('15 March 2027'); expect(await say(p, 'What is the total?', 'Expense_Data.xlsx')).toContain('4,57,800'); expect(await say(p, 'Create a professional report containing the findings from our analysis.')).toContain('I created')
    const picture = await say(p, 'Read this', 'Parking_Receipt.png'); note('12-offline-picture', picture); expect(picture).toContain('Connect to the internet and try again'); await context.setOffline(false); await p.getByLabel('Try reading Parking_Receipt.png again').click(); await expect(p.getByTestId('file-chip').filter({ hasText: 'Parking_Receipt' })).toHaveAttribute('data-status', 'ready', { timeout: 40_000 })
    // once it has been used, pictures are read offline too
    await context.setOffline(true); await p.getByTestId('file-input').setInputFiles('e2e/fixtures/chat/No_Text.png'); await expect(p.getByLabel('New message').getByTestId('file-chip')).toHaveAttribute('data-status', 'ready', { timeout: 40_000 }); await context.setOffline(false)
  })
})
