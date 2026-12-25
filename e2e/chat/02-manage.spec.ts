import { bobo, expect, fresh, full, items, replies, rows, say, shot, test } from './kit'
const menu = async (p: import('@playwright/test').Page, title: string, item: string) => { await p.getByLabel(`Options for ${title}`).click(); await p.getByRole('menuitem', { name: item, exact: true }).click() }

test('chats are named from what was said, and can be renamed, pinned, filed, archived, searched and deleted', async ({ ready: p }) => {
  await full(p); await expect(items(p)).toContainText('Your chats will be listed here')
  await say(p, 'What is 21 times 2?'); await expect(p.getByTestId('chat-title')).toHaveText('What is 21 times 2')
  await fresh(p); await say(p, 'Tell me a joke'); await fresh(p); await say(p, 'What is 30 plus 7?')
  await expect(p.getByRole('region', { name: 'Today' }).getByRole('listitem')).toHaveCount(3)
  await menu(p, 'Tell me a joke', 'Rename'); await p.getByPlaceholder('Tell me a joke').fill('Fun things'); await p.getByRole('button', { name: 'Rename', exact: true }).click(); await expect(items(p)).toContainText('Fun things')
  await menu(p, 'Fun things', 'Pin'); await expect(p.getByRole('region', { name: 'Pinned' })).toContainText('Fun things')
  await menu(p, 'What is 21 times 2', 'Put in a folder'); await p.getByPlaceholder('Folder name').fill('Sums'); await p.getByRole('button', { name: 'Move', exact: true }).click(); await expect(p.getByRole('region', { name: 'Folder: Sums' })).toContainText('21 times 2')
  await menu(p, 'What is 30 plus 7', 'Archive'); await expect(items(p)).toContainText('Archived (1)'); await shot(p, '02-chat-list')
  await p.reload(); await expect(p.getByRole('region', { name: 'Pinned' })).toContainText('Fun things'); await expect(p.getByRole('region', { name: 'Folder: Sums' })).toBeVisible(); await expect(items(p)).toContainText('Archived (1)')
  // names and message text are both searched
  await p.getByLabel('Search chats').fill('fun'); await expect(p.getByRole('region', { name: 'Search results' }).getByRole('listitem')).toHaveCount(1)
  await p.getByLabel('Search chats').fill('42'); await expect(p.getByRole('region', { name: 'Search results' })).toContainText('21 times 2'); await p.getByLabel('Search chats').fill('zebra'); await expect(items(p)).toContainText('No chat has “zebra”'); await p.getByLabel('Search chats').fill('')
  await p.getByRole('button', { name: 'Archived (1)' }).click(); await menu(p, 'What is 30 plus 7', 'Move back to recent'); await expect(p.getByRole('region', { name: 'Today' })).toContainText('30 plus 7'); await menu(p, 'Fun things', 'Unpin'); await expect(p.getByRole('region', { name: 'Pinned' })).toHaveCount(0)
  await menu(p, 'Fun things', 'Delete'); await p.getByRole('button', { name: 'Cancel' }).click(); await expect(items(p)).toContainText('Fun things'); await menu(p, 'Fun things', 'Delete'); await p.getByRole('button', { name: 'Delete', exact: true }).click(); await expect(items(p)).not.toContainText('Fun things')
  expect((await rows(p, 'conversations')).map((c) => c.title).sort()).toEqual(['What is 21 times 2', 'What is 30 plus 7'])
})
test('each chat keeps its own messages and its own open question', async ({ ready: p }) => {
  await full(p); await say(p, 'Remind me to call Ravi'); await expect(bobo(p)).toContainText(/time/i); await fresh(p)
  await say(p, 'What is 5 plus 5?'); expect(await bobo(p).innerText()).toContain('10'); await expect(p.getByText('call Ravi')).toHaveCount(1)          // only in the list
  await items(p).getByRole('button', { name: /^Remind me to call Ravi/ }).click(); await expect(p.getByTestId('user-message')).toHaveText(/call Ravi/); await say(p, 'tomorrow at 6 PM'); expect((await rows(p, 'reminders')).map((r) => r.title)).toEqual([expect.stringMatching(/call ravi/i)])
})
test('a chat that was never used isn’t kept in the list', async ({ ready: p }) => { await full(p); await fresh(p); await fresh(p); await p.reload(); await expect(items(p).getByRole('listitem')).toHaveCount(0) })
