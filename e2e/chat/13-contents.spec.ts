import { expect, fresh, full, note, say, test } from './kit'
const log: Record<string, string[][]> = {}

test('spreadsheets: sheets, sums, duplicates, blanks, formulas and filters', async ({ ready: p }) => {
  await full(p); const q = async (t: string, ...f: string[]) => { const r = await say(p, t, ...f); (log.sheets ??= []).push([t, r]); note('13-sheets', log.sheets); return r }
  expect(await q('What is the total amount?', 'Expense_Data.xlsx')).toContain('4,57,800'); expect(await q('Are there any duplicate rows?')).toMatch(/6.*7/s); expect(await q('Which rows have empty cells?')).toContain('10'); expect(await q('Which formulas are in the spreadsheet?')).toMatch(/SUM\(D2:D11\)/); expect(await q('What sheets are in this spreadsheet?')).toMatch(/Expenses[\s\S]*Summary/); expect(await q('How much was spent on Travel?')).toContain('37,500')
  await fresh(p); expect(await q('What is the total revenue?', 'Sales.csv')).toMatch(/50,000/); expect(await q('What is the total revenue for North?')).toMatch(/25,400/); expect(await q('Which rows have missing values?')).toContain('5'); expect(await q('What is the average units?')).toMatch(/\b12\b/)
})
test('documents and slides: headings, tables, and saying so when something isn’t there', async ({ ready: p }) => {
  await full(p); const q = async (t: string, ...f: string[]) => { const r = await say(p, t, ...f); (log.docs ??= []).push([t, r]); note('13-documents', log.docs); return r }
  expect(await q('How many boxes does History need?', 'Library_Plan.docx')).toContain('310'); expect(await q('What does the document say about contact?')).toContain('extension 204'); expect(await q('What does the document say about parking fees?')).toMatch(/couldn’t find|doesn’t|not|no /i)
  await fresh(p); const s = await q('Summarise this presentation', 'Solar_Pilot.pptx'); expect(s).toContain('41 MWh'); expect(s).toContain('slide 1')
})
test('pictures and scans are read on the device, and unclear ones aren’t guessed at', async ({ ready: p }) => {
  await full(p); const q = async (t: string, ...f: string[]) => { const r = await say(p, t, ...f); (log.pictures ??= []).push([t, r]); note('13-pictures', log.pictures); return r }
  expect(await q('What does this picture say?', 'Parking_Receipt.png')).toMatch(/160/); expect(await q('Until when is it valid?')).toContain('9 May 2027'); await fresh(p); const n = await q('Summarise this document', 'Scanned_Notice.pdf'); expect(n).toContain('14 August 2027'); expect(n).toMatch(/scan|picture/i)
  await fresh(p); expect(await q('What does this picture say?', 'No_Text.png')).toMatch(/unclear|no text/i)
})
