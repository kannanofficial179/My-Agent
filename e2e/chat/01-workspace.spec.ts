import { bobo, box, expect, full, replies, say, shot, test, waitReply } from './kit'

test('full screen opens over everything, keeps the chat, and closes back to where it was', async ({ ready: p }) => {
  await p.goto(`${p.url().split('#')[0]}#/notes`); await p.getByLabel('Open assistant').click(); await say(p, 'What is 12 times 12?'); expect(await bobo(p).innerText()).toContain('144')
  await box(p).fill('half written'); await p.getByLabel('Open full screen').click(); const w = p.getByTestId('workspace'); await expect(w).toBeVisible(); await p.waitForTimeout(300)
  expect(await w.boundingBox()).toMatchObject({ x: 0, y: 0, ...p.viewportSize()! }); await expect(bobo(p)).toContainText('144'); await shot(p, '01-workspace-1280')
  await p.getByLabel('Shrink to panel').click(); await expect(w).toBeHidden(); await expect(p.getByRole('dialog', { name: 'Hobbay Assistant' })).toBeVisible(); await expect(bobo(p)).toContainText('144'); expect(p.url()).toContain('#/notes')
  await p.getByLabel('Open full screen').click(); await p.getByLabel('Close assistant').click(); await expect(w).toBeHidden(); await expect(p.getByLabel('Open assistant')).toBeVisible(); expect(p.url()).toContain('#/notes')
})
test('Back leaves full screen, a refresh comes back to it with the same chat', async ({ ready: p }) => {
  await full(p); await say(p, 'What is 9 times 9?'); await p.reload(); await expect(p.getByTestId('workspace')).toBeVisible(); await expect(bobo(p)).toContainText('81')
  await p.goBack(); await expect(p.getByTestId('workspace')).toBeHidden(); await expect(p.getByRole('dialog', { name: 'Hobbay Assistant' })).toBeVisible(); await p.goForward(); await expect(p.getByTestId('workspace')).toBeVisible()
})
test('the chat list folds away and stays folded', async ({ ready: p }) => {
  await full(p); await expect(p.getByLabel('Search chats')).toBeVisible(); await p.getByLabel('Close chat list').click(); await expect(p.getByLabel('Search chats')).toBeHidden(); await p.reload(); await expect(p.getByTestId('workspace')).toBeVisible(); await expect(p.getByLabel('Search chats')).toBeHidden()
  await p.getByLabel('Open chat list').click(); await expect(p.getByLabel('Search chats')).toBeVisible()
})
test('the place in a long chat is kept between the panel, full screen and back', async ({ ready: p }) => {
  await full(p); for (let i = 2; i < 9; i++) await say(p, `What is ${i} times 111?`)
  const log = p.getByRole('log', { name: 'Conversation' }); await log.evaluate((e) => { e.scrollTop = 0 }); await p.waitForTimeout(150)
  const seen = async (t: string) => p.getByTestId('user-message').filter({ hasText: t }).evaluate((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight })
  expect(await seen('2 times')).toBe(true); await p.getByLabel('Close assistant').click(); await p.getByLabel('Open assistant').click(); await p.waitForTimeout(500); const top = await log.evaluate((e) => e.scrollTop); const max = await log.evaluate((e) => e.scrollHeight - e.clientHeight); expect(top).toBeLessThan(max - 80)
})
test('Escape closes the top thing first', async ({ ready: p }) => {
  await full(p); await p.getByLabel('Add files and more').click(); await expect(p.getByRole('menu', { name: 'Add to this chat' })).toBeVisible(); await p.keyboard.press('Escape'); await expect(p.getByRole('menu')).toBeHidden(); await expect(p.getByTestId('workspace')).toBeVisible(); await p.keyboard.press('Escape'); await expect(p.getByTestId('workspace')).toBeHidden()
})
test('a page Bobo opens is shown, with the chat back in its panel', async ({ ready: p }) => {
  await full(p); const n = await replies(p).count(); await box(p).fill('Open my Notes.'); await box(p).press('Enter'); await expect(p).toHaveURL(/#\/notes/); await waitReply(p, n); await expect(p.getByTestId('workspace')).toBeHidden()
})
