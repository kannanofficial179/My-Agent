import { readFileSync, statSync } from 'node:fs'
import { bobo, download, expect, full, made, note, rows, say, shot, test } from './kit'

test('each kind of file is made, saved and downloads as what it says it is', async ({ ready: p }) => {
  await full(p); const log: Record<string, string>[] = []
  for (const [ask, ext, magic] of [['Create a simple text file about my project.', 'txt', ''], ['Create a Markdown document.', 'md', ''], ['Create a professional PDF report.', 'pdf', '%PDF-'], ['Create a Word document with headings and sections.', 'docx', 'PK'], ['Create an Excel spreadsheet with sample expense data.', 'xlsx', 'PK'], ['Create a CSV containing the same data.', 'csv', ''], ['Create a presentation about solar power', 'pptx', 'PK']] as const) {
    let got = await say(p, ask); if (!/I created/.test(got) && /\?/.test(got)) got = await say(p, 'Library move')
    expect(got, ask).toContain('I created'); await expect(made(p)).toBeVisible(); const path = await download(p, `made.${ext}`); expect(path).toContain(ext); expect(statSync(path).size).toBeGreaterThan(40); expect(readFileSync(path).subarray(0, 5).toString('latin1')).toContain(magic); log.push({ ask, got, path })
  }
  note('06-created', log); const csv = readFileSync('e2e-results/bobo-chat/files/made.csv', 'utf8'); expect(csv).toMatch(/Category/); await shot(p, '06-created')
  const files = (await rows(p, 'chatFiles')).filter((f) => f.origin === 'generated'); expect(files.length).toBe(7); await p.reload(); await expect(p.getByTestId('made-card')).toHaveCount(7); await download(p, 'after-refresh.pptx')
})
test('changes make new versions of the same document, and an old version can come back', async ({ ready: p }) => {
  await full(p); const log: string[][] = []; const go = async (t: string) => { const r = await say(p, t); log.push([t, r]); note('06-revisions', log); return r }
  await say(p, 'Summarise this document', 'Library_Plan.docx'); expect(await go('Create a Word document from this analysis')).toContain('It covers')
  for (const [i, t] of ['Add an introduction.', 'Change the title to Library Move Plan.', 'Add a summary table.'].entries()) { const r = await go(t); expect(r).toContain(`version ${i + 2}`); await expect(made(p)).toHaveAttribute('data-version', String(i + 2)) }
  expect(await go('Correct the second section.')).toMatch(/what|which|\?/i); expect((await rows(p, 'chatFiles')).filter((f) => f.origin === 'generated').length).toBe(1)
  await go('Generate the final version.'); await download(p, 'revised.docx'); await made(p).getByRole('button', { name: 'Preview' }).click(); const v = p.getByTestId('file-preview'); await expect(v).toContainText('Library Move Plan'); await expect(v.getByRole('heading', { name: /Introduction/ })).toBeVisible(); await expect(v.getByRole('table').first()).toBeVisible(); await shot(p, '06-preview')
  await p.getByLabel('Close', { exact: true }).click(); const opts = made(p).getByLabel('Go back to a version'); await opts.selectOption('1'); await expect(made(p)).toHaveAttribute('data-version', '6'); await made(p).getByRole('button', { name: 'Preview' }).click(); await expect(v).toContainText('Summary of Library Plan'); await expect(v.getByRole('heading', { name: /Introduction/ })).toHaveCount(0)
})
test('nothing is claimed when there is nothing to change', async ({ ready: p }) => { await full(p); const r = await say(p, 'Add a summary table.'); expect(r).not.toMatch(/I created|version 2/); await expect(p.getByTestId('made-card')).toHaveCount(0); expect(await bobo(p).innerText()).toBeTruthy() })
