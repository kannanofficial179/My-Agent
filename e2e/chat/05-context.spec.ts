import { bobo, expect, fresh, full, rows, say, setting, shot, test } from './kit'
const panel = (p: import('@playwright/test').Page) => p.getByRole('region', { name: 'Context window' })

test('the panel shows what is in use, and leaving a file out really keeps it out', async ({ ready: p }) => {
  await full(p); await say(p, 'Remember that my office is in Madurai'); await say(p, 'Summarise this document', 'Project_Report_A.pdf'); await say(p, 'Summarise this document', 'Project_Report_B.pdf'); await p.getByLabel('Context window').click()
  await expect(panel(p)).toContainText('Files (2)'); await expect(panel(p)).toContainText('Made on this device. No tokens are used.'); await expect(panel(p)).toContainText(/Madurai/); await expect(panel(p)).toContainText('tokens'); await expect(panel(p).getByRole('listitem').filter({ hasText: 'Summarise this document' })).toHaveCount(2); await shot(p, '05-context')
  const b = panel(p).getByRole('switch', { name: /Project_Report_B/ }); await b.click(); await expect(b).toHaveAttribute('aria-checked', 'false')
  const got = await say(p, 'What is the deadline?'); expect(got).toContain('15 March 2027'); expect(got).not.toContain('30 April'); expect(await say(p, 'Compare both documents')).toContain('two files')
  expect((await rows(p, 'chatFiles')).length).toBe(2); await p.reload(); await p.getByLabel('Context window').click(); await expect(b).toHaveAttribute('aria-checked', 'false'); await b.click(); expect(await say(p, 'Compare both documents')).toContain('30 April 2027')
})
test('an earlier chat can be used, is named, and can be left out', async ({ ready: p }) => {
  await full(p); await say(p, 'Summarise this document', 'Garden_Notes.txt'); await fresh(p); expect(await say(p, 'What was the deadline in the previous document?')).toContain('5 February 2027'); await expect(bobo(p)).toContainText('From an earlier chat'); await p.getByLabel('Context window').click()
  const sw = panel(p).getByRole('switch', { name: /Garden notes/i }); await sw.click(); await expect(sw).toHaveAttribute('aria-checked', 'false'); expect(await say(p, 'What was the deadline in the previous document?')).not.toContain('5 February'); await setting(p, { chatRecall: false }); await p.reload(); await fresh(p); expect(await say(p, 'What was the deadline in the previous document?')).toContain('switched off')
})
test('a message or file in the panel leads to its place in the chat', async ({ ready: p }) => { await full(p); await say(p, 'Summarise this document', 'Library_Plan.docx'); for (let i = 0; i < 4; i++) await say(p, `What is ${i} plus 40?`); await p.getByLabel('Context window').click(); await panel(p).getByRole('button', { name: 'Library_Plan.docx' }).click(); await expect(p.getByTestId('user-message').first()).toBeInViewport() })
