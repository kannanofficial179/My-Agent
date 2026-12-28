import { z } from 'zod'
import { dumpAll, restoreAll } from './db'
import { listGames } from './db'
import { ownerNow } from '@/files/storage'

export const BACKUP_APP = 'grandmaster-ai'
export const BACKUP_VERSION = 1

const row = z.record(z.string(), z.unknown())
const rows = z.array(row)

const backupSchema = z.object({
  app: z.literal(BACKUP_APP),
  version: z.number().int().min(1).max(BACKUP_VERSION),
  exportedAt: z.number(),
  data: z.object({
    profile: rows.default([]),
    settings: z.array(z.object({ key: z.string(), value: z.unknown() })).default([]),
    games: rows.default([]),
    analyses: rows.default([]),
    puzzleProgress: rows.default([]),
    puzzleAttempts: rows.default([]),
    training: rows.default([]),
    achievements: rows.default([]),
    openingProgress: rows.default([]),
    lessonProgress: rows.default([]),
    coach: rows.default([]),
    daily: rows.default([]),
    gameSaves: rows.default([]),
    gameRuns: rows.default([]),
    gameStats: rows.default([]),
    dailyChallenges: rows.default([]),
    notes: rows.default([]),
    tasks: rows.default([]),
    reminders: rows.default([]),
    alarms: rows.default([]),
    events: rows.default([]),
    focusSessions: rows.default([]),
    conversations: rows.default([]),
    messages: rows.default([]),
    agentActions: rows.default([]),
    agentContext: rows.default([]),
    workflows: rows.default([]),
    workflowRuns: rows.default([]),
    memories: rows.default([]),
    tracks: rows.default([]),
    playlists: rows.default([]),
    playHistory: rows.default([]),
    videos: rows.default([]),
    videoCollections: rows.default([]),
    watchHistory: rows.default([]),
    activity: rows.default([]),
    personalRules: rows.default([]),
    ruleHistory: rows.default([]),
    dailyRoutines: rows.default([]),
    routineCompletions: rows.default([]),
    personProfiles: rows.default([]),
    personNotes: rows.default([]),
    customAssistants: rows.default([]),
    researchHistory: rows.default([]),
    learningCollections: rows.default([]),
    learningHistory: rows.default([]),
    lifePlans: rows.default([]),
    brainSessions: rows.default([]),
    budgets: rows.default([]),
    budgetMembers: rows.default([]),
    budgetPayments: rows.default([]),
    budgetExpenses: rows.default([]),
    budgetCategories: rows.default([]),
    budgetItems: rows.default([]),
    budgetAllocations: rows.default([]),
    budgetSettlements: rows.default([]),
    budgetReceipts: rows.default([]),
    budgetEvents: rows.default([]),
    budgetEntries: rows.default([]),
    budgetPlans: rows.default([]),
    nutrition: rows.optional(),
  }),
})

// Row-level checks for the rows that the app depends on most.
const gameRow = z.object({
  id: z.string().min(1), sans: z.array(z.string()), fen: z.string(), startFen: z.string(),
  status: z.enum(['active', 'finished']), mode: z.enum(['ai', 'local']), updatedAt: z.number(),
}).passthrough()
const profileRow = z.object({ id: z.string(), name: z.string(), rating: z.number(), xp: z.number() }).passthrough()

export interface BackupSummary {
  exportedAt: number
  counts: Record<string, number>
}

export async function createBackup(): Promise<string> {
  const data = await dumpAll({ uid: ownerNow() })
  return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: Date.now(), data }, null, 1)
}

export type ParseResult = { ok: true; summary: BackupSummary; data: Record<string, unknown[]> } | { ok: false; error: string }

/** Validate untrusted backup text without touching the database. */
export function parseBackup(text: string): ParseResult {
  let json: unknown
  try { json = JSON.parse(text) } catch { return { ok: false, error: 'This file is not valid JSON.' } }
  const parsed = backupSchema.safeParse(json)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { ok: false, error: `Not a Hobbay backup (${first.path.join('.') || 'root'}: ${first.message}).` }
  }
  const d = parsed.data.data
  for (const g of d.games) {
    const r = gameRow.safeParse(g)
    if (!r.success) return { ok: false, error: `A saved game is damaged (${r.error.issues[0].path.join('.')}).` }
  }
  for (const p of d.profile) {
    const r = profileRow.safeParse(p)
    if (!r.success) return { ok: false, error: `The profile in this backup is damaged (${r.error.issues[0].path.join('.')}).` }
  }
  const counts: Record<string, number> = {}
  for (const [k, v] of Object.entries(d)) if (v) counts[k] = (v as unknown[]).length
  return { ok: true, summary: { exportedAt: parsed.data.exportedAt, counts }, data: d as Record<string, unknown[]> }
}

/** Restore a previously validated backup. `replace` wipes current data first (callers must confirm). */
export async function applyBackup(data: Record<string, unknown[]>, mode: 'replace' | 'merge') {
  await restoreAll(data, mode, ownerNow() ?? 'device')
}

export function downloadText(filename: string, text: string, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function exportAllPgn(): Promise<string> {
  const games = await listGames()
  return games.map((g) => g.pgn).filter(Boolean).join('\n\n')
}
