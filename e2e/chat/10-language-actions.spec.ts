import { expect, full, note, rows, say, setting, shot, test } from './kit'

test('Tamil and Thanglish requests about files', async ({ ready: p }) => {
  await full(p); const log: string[][] = []; const go = async (t: string, ...f: string[]) => { const r = await say(p, t, ...f); log.push([t, r]); note('10-languages', log); return r }
  expect(await go('இந்த PDF-ஐ சுருக்கமாக சொல்லு.', 'Project_Report_A.pdf')).toContain('Project Lotus'); expect(await go('Indha file la important dates enna?')).toContain('15 March 2027')
  expect(await go('Previous document oda compare pannu.', 'Project_Report_B.pdf')).toContain('30 April 2027'); expect(await go('Andha second point explain pannu.')).toContain('Budget'); expect(await go('Idha PDF ah create pannu.')).toMatch(/I created .*\.pdf/); await shot(p, '10-tamil')
})
test('Bobo still does everything else from the full-screen chat', async ({ ready: p }) => {
  await full(p); const log: string[][] = []; const go = async (t: string) => { await full(p); const r = await say(p, t); log.push([t, r, p.url().split('#')[1]]); note('10-actions', log); return r }
  await go('Open my Notes.'); expect(p.url()).toContain('#/notes'); expect(await go('Create a note.')).toMatch(/\?/); await go('Buy seeds for the garden'); expect(JSON.stringify(await rows(p, 'notes'))).toContain('seeds')
  expect(await go('Show my tasks.')).toMatch(/task/i); await go('Open Music.'); expect(p.url()).toContain('#/music'); expect(await go('Pause the currently playing song.')).toMatch(/nothing|no (song|music)|isn|not/i); expect(await go('Open Streaming.')).toContain('switched off'); await go('Open Settings.'); expect(p.url()).toContain('#/settings'); await go('Start a focus session.')
  await setting(p, { streamingEnabled: true }); await p.reload(); await go('Open Streaming.'); expect(p.url()).toContain('#/streaming')
  expect(new Set((await rows(p, 'messages')).map((m) => m.conversationId)).size).toBe(1)
})
