import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { useChat } from '@/agent/ui/chatStore'
import { getFile } from './storage'
import { put } from './testkit'
import { useFiles } from './store'
import { useApp } from '@/store/app'

const chat = () => useChat.getState()
async function say(text: string, ...files: string[]) {
  if (files.length) { if (!chat().conversationId) { await chat().attachFiles([]) } for (const f of files) await put(chat().conversationId!, f) }
  await chat().send(text); const m = chat().messages[chat().messages.length - 1]; return m
}
beforeEach(async () => { await useApp.getState().reload(); await chat().clearHistory() })

describe('one conversation about three files', () => {
  it('keeps the thread through all thirteen steps', async () => {
    let m = await say('Please analyse this document and give me a summary of its important points.', 'Project_Report_A.pdf')
    expect(m.text).toContain('Project Lotus'); expect(m.text).toContain('15 March 2027'); expect(m.sources!.length).toBeGreaterThan(2)
    m = await say('What is the most important deadline mentioned in it?'); expect(m.text).toContain('15 March 2027'); expect(m.text).toContain('page 2')
    m = await say('Explain that deadline in simple English.'); expect(m.text).toMatch(/last day/); expect(m.text).toContain('15 March 2027')
    m = await say('Who is responsible for completing it?'); expect(m.text).toContain('Priya Raman')
    m = await say('Compare this with the previous document.', 'Project_Report_B.pdf')
    for (const t of ['INR 480,000', 'INR 525,000', '15 March 2027', '30 April 2027', 'Priya Raman', 'Arun Selvam', 'training course', 'archived']) expect(m.text).toContain(t)
    const second = /^2\. .*\((\w+)\)/m.exec(m.text)![1]
    m = await say('Which document has the later deadline?'); expect(m.text).toMatch(/^\*\*Project_Report_B\.pdf\*\* has the later deadline/)
    m = await say('Explain the second difference you identified.'); expect(m.text).toContain(second); expect(m.text).toContain('480,000'); expect(m.text).toContain('525,000')
    m = await say('Analyse the total expenses and identify the highest expense category.', 'Expense_Data.xlsx'); expect(m.text).toContain('4,57,800'); expect(m.text).toContain('Equipment'); expect(m.text).toContain('2,40,000')
    m = await say('Compare the expense information with the project report and identify any relevant differences.'); expect(m.text).toContain('37,500'); expect(m.text).toContain('45,000'); expect(m.text).toContain('Project_Report_B.pdf')
    m = await say('Create a professional report containing the findings from our analysis.'); expect(m.failed, m.text).toBeFalsy(); expect(m.files).toHaveLength(1)
    const made = (await getFile(m.files![0]))!; expect(made.version).toBe(1); for (const t of ['15 March 2027', '30 April 2027', 'Equipment', '## Conclusion', '## Sources']) expect(made.spec!.markdown).toContain(t)
    m = await say('Add a separate comparison section and improve the conclusion.'); const v2 = (await getFile(made.id))!
    expect(m.files).toEqual([made.id]); expect(v2.version).toBe(2); expect(v2.spec!.markdown).toContain('## Comparison'); expect(v2.spec!.markdown!.split('## Conclusion')[1]).not.toBe(made.spec!.markdown!.split('## Conclusion')[1])
    // a refresh: everything in memory is gone
    const id = chat().conversationId!; useChat.setState({ conversationId: null, messages: [] }); useFiles.setState({ conversationId: null, files: [] }); await chat().open(); expect(chat().conversationId).toBe(id); expect(chat().messages).toHaveLength(22)
    m = await say('Summarize everything we have analysed so far.'); for (const t of ['Project_Report_A.pdf', 'Project_Report_B.pdf', 'Expense_Data.xlsx', '15 March 2027', '30 April 2027', 'Equipment', '4,57,800', 'version 2']) expect(m.text).toContain(t)
    await chat().newChat(); m = await say('What was the deadline in the previous report?'); expect(m.text).toMatch(/Which one do you mean/); expect(m.chips).toEqual(expect.arrayContaining(['Project_Report_A.pdf', 'Project_Report_B.pdf']))
    m = await say('Project_Report_B.pdf'); expect(m.text).toContain('30 April 2027'); expect(m.recalled![0].conversationId).toBe(id)
  }, 60_000)
})
