import { bobo, expect, fresh, full, note, rows, say, shot, test } from './kit'

test('thirteen steps about three files, in one conversation', async ({ ready: p }) => {
  test.setTimeout(180_000); const log: { step: number; ask: string; files: string[]; expected: string[]; received: string; pass: boolean }[] = []
  const step = async (n: number, ask: string, expected: string[], ...files: string[]) => { const got = await say(p, ask, ...files); const missing = expected.filter((e) => !got.includes(e)); log.push({ step: n, ask, files, expected, received: got, pass: !missing.length }); note('04-conversation', log); expect(missing, `step ${n}: ${got}`).toEqual([]); return got }
  await full(p)
  await step(1, 'Please analyse this document and give me a summary of its important points.', ['Project Lotus', 'INR 480,000', '15 March 2027'], 'Project_Report_A.pdf')
  await step(2, 'What is the most important deadline mentioned in it?', ['15 March 2027', 'page 2'])
  await step(3, 'Explain that deadline in simple English.', ['15 March 2027', 'last day'])
  await step(4, 'Who is responsible for completing it?', ['Priya Raman'])
  const diff = await step(5, 'Compare this with the previous document.', ['INR 480,000', 'INR 525,000', '15 March 2027', '30 April 2027', 'Priya Raman', 'Arun Selvam', 'training course', 'archived for seven years'], 'Project_Report_B.pdf'); await shot(p, '04-step-05')
  await step(6, 'Which document has the later deadline?', ['Project_Report_B.pdf has the later deadline', '30 April 2027'])
  expect(diff.replace(/\s+/g, ' ')).toMatch(/2\. Changed \(Budget\)/); await step(7, 'Explain the second difference you identified.', ['Budget', '480,000', '525,000'])
  await step(8, 'Analyse the total expenses and identify the highest expense category.', ['4,57,800', 'Highest category: Equipment', '2,40,000'], 'Expense_Data.xlsx'); await shot(p, '04-step-08')
  await step(9, 'Compare the expense information with the project report and identify any relevant differences.', ['37,500', '45,000', 'Project_Report_A.pdf', 'Project_Report_B.pdf'])
  await step(10, 'Create a professional report containing the findings from our analysis.', ['I created', '.pdf']); await expect(p.getByTestId('made-card').last()).toHaveAttribute('data-version', '1')
  await step(11, 'Add a separate comparison section and improve the conclusion.', ['version 2', 'Comparison', 'conclusion']); await p.getByTestId('made-card').last().getByRole('button', { name: 'Preview' }).click(); await expect(p.getByTestId('file-preview')).toContainText('Points to confirm'); await expect(p.getByTestId('file-preview').getByRole('heading', { name: 'Comparison', exact: true })).toBeVisible(); await shot(p, '04-step-11-preview'); await p.getByLabel('Close', { exact: true }).click()
  await p.reload(); await expect(p.getByTestId('user-message')).toHaveCount(11)
  await step(12, 'Summarize everything we have analysed so far.', ['Project_Report_A.pdf', 'Project_Report_B.pdf', 'Expense_Data.xlsx', '15 March 2027', '30 April 2027', '4,57,800', 'Equipment', 'version 2'])
  expect(new Set((await rows(p, 'messages')).map((m) => m.conversationId)).size).toBe(1); await shot(p, '04-step-12')
  await fresh(p); await step(13, 'What was the deadline in the previous report?', ['Which one do you mean', 'Project_Report_A.pdf', 'Project_Report_B.pdf']); await p.getByRole('button', { name: 'Project_Report_A.pdf', exact: true }).click(); await expect(bobo(p)).toContainText('15 March 2027'); await expect(p.getByTestId('recalled')).toContainText('Earlier chat'); await shot(p, '04-step-13')
})
