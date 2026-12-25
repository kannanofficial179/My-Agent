import { readFileSync } from 'node:fs'
import { bobo, box, expect, FILES, full, replies, rows, say, test, waitReply } from './kit'

test('Enter sends, Shift+Enter starts a line, and nothing empty is sent', async ({ ready: p }) => {
  await full(p); await expect(p.getByLabel('Send message')).toBeDisabled(); await box(p).fill('   '); await box(p).press('Enter'); await expect(p.getByTestId('user-message')).toHaveCount(0)
  await box(p).fill('What is'); await box(p).press('Shift+Enter'); await box(p).pressSequentially('4 times 4?'); await expect(box(p)).toHaveValue('What is\n4 times 4?'); await box(p).press('Enter'); await waitReply(p, 0); await expect(p.getByTestId('user-message')).toHaveCount(1); await expect(box(p)).toHaveValue('')
})
test('pressing many times sends once', async ({ ready: p }) => {
  await full(p); await box(p).fill('Create a note: Lamp oil'); await p.getByLabel('Send message').evaluate((b: HTMLElement) => { for (let i = 0; i < 6; i++) b.click() }); await waitReply(p, 0); await p.waitForTimeout(300); await expect(p.getByTestId('user-message')).toHaveCount(1); expect((await rows(p, 'notes')).filter((n) => /Lamp oil/.test(JSON.stringify(n))).length).toBe(1)
  await p.getByRole('button', { name: 'New chat' }).evaluate((b: HTMLElement) => { for (let i = 0; i < 5; i++) b.click() }); await box(p).fill('What is 2 plus 2?'); await box(p).press('Enter'); await expect(p.getByTestId('user-message')).toHaveCount(1); await waitReply(p, 0); await expect(p.getByTestId('user-message')).toContainText('2 plus 2'); expect((await rows(p, 'conversations')).length).toBe(2)
})
test('a file picked and sent in the same moment goes with the message', async ({ ready: p }) => {
  await full(p); await p.evaluate((b64) => { const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'Library_Plan.docx'); const d = new DataTransfer(); d.items.add(f); document.querySelector('[data-testid=workspace]')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); const t = document.querySelector<HTMLTextAreaElement>('[aria-label="Message the assistant"]')!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(t, 'Summarise this document'); t.dispatchEvent(new Event('input', { bubbles: true })); setTimeout(() => t.form!.requestSubmit(), 0) }, readFileSync(`${FILES}Library_Plan.docx`).toString('base64'))
  await waitReply(p, 0); await expect(p.getByTestId('user-message').getByTestId('file-chip')).toHaveCount(1); await expect(bobo(p)).toContainText('20 June 2027')
})
test('an earlier message can be changed; what came after it goes', async ({ ready: p }) => {
  await full(p); await say(p, 'What is 3 times 3?'); await say(p, 'What is 5 times 5?'); const first = p.getByTestId('user-message').first(); await first.hover(); await first.getByLabel('Edit message').click(); await expect(box(p)).toHaveValue('What is 3 times 3?'); await expect(p.getByText('Editing your message')).toBeVisible(); await p.getByLabel('Stop editing').click(); await expect(box(p)).toHaveValue('')
  await first.hover(); await first.getByLabel('Edit message').click(); await box(p).fill('What is 3 times 30?'); await box(p).press('Enter'); await expect(bobo(p)).toContainText('90'); await expect(p.getByTestId('user-message')).toHaveCount(1); await p.reload(); await expect(p.getByTestId('user-message')).toHaveCount(1); await expect(bobo(p)).toContainText('90')
})
test('copy and feedback', async ({ ready: p, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']); await full(p); await say(p, 'What is 11 times 11?'); await bobo(p).getByLabel('Copy message').click(); expect(await p.evaluate(() => navigator.clipboard.readText())).toContain('121'); await bobo(p).getByLabel('Good answer').click(); await expect(bobo(p).getByLabel('Good answer')).toHaveAttribute('aria-pressed', 'true'); await p.reload(); await expect(bobo(p).getByLabel('Good answer')).toHaveAttribute('aria-pressed', 'true')
})
test('stopping while a file is being read, then going on', async ({ ready: p }) => {
  await full(p); await p.getByTestId('file-input').setInputFiles(`${FILES}Scanned_Notice.pdf`); await expect(p.getByTestId('file-chip')).toHaveAttribute('data-status', 'reading'); await box(p).fill('Summarise this document'); await p.getByLabel('Send message').click(); await expect(p.getByTestId('activity-percent')).toBeVisible(); await p.getByRole('button', { name: 'Stop', exact: true }).click(); await expect(bobo(p)).toContainText('Stopped'); await expect(p.getByLabel('Send message')).toBeVisible(); expect(await say(p, 'What is 1 plus 1?')).toContain('2')
  await expect(p.getByTestId('file-chip').first()).toHaveAttribute('data-status', 'ready', { timeout: 60_000 }); expect(await say(p, 'Summarise the document')).toMatch(/Scanned_Notice/)
})
test('a message a refresh cut off is marked, and can be tried again', async ({ ready: p }) => {
  await full(p); await p.getByTestId('file-input').setInputFiles(`${FILES}Scanned_Notice.pdf`); await expect(p.getByTestId('file-chip')).toBeVisible(); await box(p).fill('Summarise this document'); await p.getByLabel('Send message').click(); await expect(p.getByTestId('user-message')).toBeVisible(); await p.waitForTimeout(150); await p.reload(); await expect(p.getByText('This wasn’t answered')).toBeVisible(); await p.getByRole('button', { name: 'Try again' }).click(); await waitReply(p, 0); await expect(bobo(p)).toContainText('Scanned_Notice.pdf'); await expect(replies(p)).toHaveCount(1)
})
