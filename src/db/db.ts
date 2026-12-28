import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type {
  DailyChallengeRow, GameRun, GameSave, GameStats, Note, Task, Reminder, Alarm, CalEvent, FocusSession, Conversation, ChatMessage, AgentActionLog, AgentContextRow, Memory, Workflow, WorkflowRun, Track, Playlist, PlayEvent, MusicFile,
  AchievementRow, CoachMessage, DailyStats, GameAnalysis, GameRecord, LessonProgress,
  OpeningProgress, Profile, PuzzleAttempt, PuzzleProgress, TrainingSession,
  Video, VideoCollection, WatchEntry, ActivityDay,
} from './types'
import type { PersonalRule, RuleEntry, Routine, RoutineCompletion } from '@/life/types'
import type { BrowserRow } from '@/browser/types'
import type { BehaviourRow } from '@/adaptive/types'
import type { PersonProfile, PersonNote } from '@/people/types'
import type { CustomAssistant } from '@/studio/types'
import type { Research } from '@/research/types'
import type { LearningCollection, LearningEvent } from '@/research/learning'
import type { LifePlan } from '@/guidance/types'
import type { BrainSession } from '@/brain/store'
import type { ShareRecord } from '@/share/history'
import type { Budget, BudgetMember, BudgetPayment, BudgetExpense, BudgetCategory, ExpenseItem, ExpenseAllocation, BudgetSettlement, BudgetReceipt, BudgetEvent, MoneyEntry, MoneyPlan } from '@/budgets/types'

export const DB_NAME = 'grandmaster-ai'
export const DB_VERSION = 21

interface Schema extends DBSchema {
  profile: { key: string; value: Profile }
  settings: { key: string; value: unknown }
  games: { key: string; value: GameRecord; indexes: { byUpdated: number; byStatus: string } }
  analyses: { key: string; value: GameAnalysis & { gameId: string } }
  puzzleProgress: { key: string; value: PuzzleProgress }
  puzzleAttempts: { key: number; value: PuzzleAttempt; indexes: { byAt: number } }
  training: { key: number; value: TrainingSession; indexes: { byAt: number } }
  achievements: { key: string; value: AchievementRow }
  openingProgress: { key: string; value: OpeningProgress }
  lessonProgress: { key: string; value: LessonProgress }
  coach: { key: number; value: CoachMessage; indexes: { byGame: string } }
  daily: { key: string; value: DailyStats }
  gameSaves: { key: string; value: GameSave; indexes: { byGame: string } }
  gameRuns: { key: number; value: GameRun; indexes: { byGame: string } }
  gameStats: { key: string; value: GameStats }
  dailyChallenges: { key: string; value: DailyChallengeRow; indexes: { byDate: string } }
  notes: { key: string; value: Note }
  tasks: { key: string; value: Task }
  reminders: { key: string; value: Reminder }
  alarms: { key: string; value: Alarm }
  events: { key: string; value: CalEvent; indexes: { byDate: string } }
  focusSessions: { key: string; value: FocusSession }
  conversations: { key: string; value: Conversation }
  messages: { key: string; value: ChatMessage; indexes: { byConv: string } }
  agentActions: { key: string; value: AgentActionLog }
  agentContext: { key: string; value: AgentContextRow }
  workflows: { key: string; value: Workflow }
  memories: { key: string; value: Memory; indexes: { byKind: string } }
  workflowRuns: { key: string; value: WorkflowRun; indexes: { byWorkflow: string } }
  tracks: { key: string; value: Track; indexes: { byAdded: number } }
  playlists: { key: string; value: Playlist }
  playHistory: { key: string; value: PlayEvent; indexes: { byAt: number } }
  musicFiles: { key: string; value: MusicFile }
  videos: { key: string; value: Video }
  videoCollections: { key: string; value: VideoCollection }
  watchHistory: { key: string; value: WatchEntry }
  activity: { key: string; value: ActivityDay }
  personalRules: { key: string; value: PersonalRule }
  ruleHistory: { key: string; value: RuleEntry; indexes: { byRule: string } }
  dailyRoutines: { key: string; value: Routine }
  routineCompletions: { key: string; value: RoutineCompletion; indexes: { byRoutine: string } }
  personProfiles: { key: string; value: PersonProfile }
  personNotes: { key: string; value: PersonNote; indexes: { byPerson: string } }
  customAssistants: { key: string; value: CustomAssistant }
  researchHistory: { key: string; value: Research; indexes: { byAt: number } }
  learningCollections: { key: string; value: LearningCollection }
  learningHistory: { key: string; value: LearningEvent; indexes: { byAt: number } }
  lifePlans: { key: string; value: LifePlan }
  brainSessions: { key: string; value: BrainSession; indexes: { byAt: number } }
  budgets: { key: string; value: Budget }
  budgetMembers: { key: string; value: BudgetMember; indexes: { byBudget: string } }
  budgetPayments: { key: string; value: BudgetPayment; indexes: { byBudget: string } }
  budgetExpenses: { key: string; value: BudgetExpense; indexes: { byBudget: string } }
  budgetCategories: { key: string; value: BudgetCategory; indexes: { byBudget: string } }
  budgetItems: { key: string; value: ExpenseItem; indexes: { byBudget: string; byExpense: string } }
  budgetAllocations: { key: string; value: ExpenseAllocation; indexes: { byBudget: string; byExpense: string } }
  budgetSettlements: { key: string; value: BudgetSettlement; indexes: { byBudget: string } }
  budgetReceipts: { key: string; value: BudgetReceipt; indexes: { byBudget: string; byExpense: string } }
  budgetEvents: { key: string; value: BudgetEvent; indexes: { byBudget: string } }
  budgetEntries: { key: string; value: MoneyEntry; indexes: { byBudget: string } }
  budgetPlans: { key: string; value: MoneyPlan; indexes: { byBudget: string } }
  /** Hobbay's browser: bookmarks, history, reading list and open tabs (addresses only, never page contents). */
  browser: { key: string; value: BrowserRow; indexes: { byKind: string } }
  /** What Bobo learned from activity the person chose to share: sessions, observations, preferences and saved methods. */
  behaviour: { key: string; value: BehaviourRow; indexes: { byKind: string } }
  /** Sharing: what was sent or received (details only), and files received from other devices. Device-only: not in backups or the cloud. */
  shareHistory: { key: string; value: ShareRecord; indexes: { byAt: number } }
  /** Files in Bobo's conversations and what was read from them. This device only, like the files themselves. */
  chatFiles: { key: string; value: import('@/files/types').ChatFile; indexes: { byConv: string; byHash: string } }
  /** Food diary, body notes, plans and health profile. Never in the general cloud copy. */
  nutrition: { key: string; value: import('@/nutrition/types').NutritionRow; indexes: { byOwner: string } }
  /** Meal photos, only when the person chose to keep them. Device-only: not in backups and not mirrored to the cloud. */
  nutritionPhotos: { key: string; value: import('@/nutrition/types').MealPhoto }
  chatBlobs: { key: string; value: { hash: string; blob: Blob } }
  /** Videos kept for watching offline, and their bytes in pieces. This device only: not in backups or the cloud copy. */
  offlineVideos: { key: string; value: import('./types').OfflineVideo }
  offlineParts: { key: [string, number]; value: { id: string; n: number; blob: Blob; size: number; sum: string } }
  sharedFiles: { key: string; value: { id: string; blob: Blob; name: string; mime: string; size: number; root: string; at: number; from: string } }
  /** Personal background pictures. Device-only: not in backups and not mirrored to the cloud. */
  backgroundImages: { key: string; value: { id: string; blob: Blob; name: string; addedAt: number } }
}

export type StoreName =
  | 'profile' | 'settings' | 'games' | 'analyses' | 'puzzleProgress' | 'puzzleAttempts'
  | 'training' | 'achievements' | 'openingProgress' | 'lessonProgress' | 'coach' | 'daily'
  | 'gameSaves' | 'gameRuns' | 'gameStats' | 'dailyChallenges'
  | 'notes' | 'tasks' | 'reminders' | 'alarms' | 'events' | 'focusSessions'
  | 'conversations' | 'messages' | 'agentActions' | 'agentContext' | 'workflows' | 'workflowRuns' | 'memories'
  | 'tracks' | 'playlists' | 'playHistory'
  | 'videos' | 'videoCollections' | 'watchHistory' | 'activity'
  | 'personalRules' | 'ruleHistory' | 'dailyRoutines' | 'routineCompletions' | 'personProfiles' | 'personNotes' | 'customAssistants' | 'researchHistory' | 'learningCollections' | 'learningHistory' | 'lifePlans' | 'brainSessions' | 'budgets' | 'budgetMembers' | 'budgetPayments' | 'budgetExpenses' | 'budgetCategories' | 'budgetItems' | 'budgetAllocations' | 'budgetSettlements' | 'budgetReceipts' | 'budgetEvents' | 'budgetEntries' | 'budgetPlans' | 'behaviour' | 'browser' | 'nutrition'
/** Every persistent store, in a stable order. Used by backup/restore. */
export const STORES: StoreName[] = [
  'profile', 'settings', 'games', 'analyses', 'puzzleProgress', 'puzzleAttempts',
  'training', 'achievements', 'openingProgress', 'lessonProgress', 'coach', 'daily',
  'gameSaves', 'gameRuns', 'gameStats', 'dailyChallenges',
  'notes', 'tasks', 'reminders', 'alarms', 'events', 'focusSessions',
  'conversations', 'messages', 'agentActions', 'agentContext', 'workflows', 'workflowRuns', 'memories',
  'tracks', 'playlists', 'playHistory',
  'videos', 'videoCollections', 'watchHistory', 'activity',
  'personalRules', 'ruleHistory', 'dailyRoutines', 'routineCompletions', 'personProfiles', 'personNotes', 'customAssistants', 'researchHistory', 'learningCollections', 'learningHistory', 'lifePlans', 'brainSessions', 'budgets', 'budgetMembers', 'budgetPayments', 'budgetExpenses', 'budgetCategories', 'budgetItems', 'budgetAllocations', 'budgetSettlements', 'budgetReceipts', 'budgetEvents', 'budgetEntries', 'budgetPlans', 'behaviour', 'browser', 'nutrition',
]
/** Personal rules, notes about other people and assistant instructions: kept out of the cloud copy. They are in a backup file you export yourself. */
export const PRIVATE_STORES = new Set<StoreName>(['personalRules', 'ruleHistory', 'personProfiles', 'personNotes', 'customAssistants', 'researchHistory', 'learningCollections', 'learningHistory', 'lifePlans', 'brainSessions', 'behaviour', 'browser', 'nutrition'])
/** Stores whose rows carry no in-row key (key-value style). */
const KV_STORES = new Set<StoreName>(['settings'])

let dbp: Promise<IDBPDatabase<Schema>> | null = null

export function getDb(): Promise<IDBPDatabase<Schema>> {
  if (dbp) return dbp
  const opened: Promise<IDBPDatabase<Schema>> = openDB<Schema>(DB_NAME, DB_VERSION, {
    // the browser closed the connection (seen on phones after a long time in the background): open it again on next use
    terminated() { if (dbp === opened) dbp = null },
    // a newer copy of the app is waiting to upgrade: step out of its way
    blocking() { if (dbp === opened) { dbp = null; void opened.then((d) => d.close()) } },
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
      db.createObjectStore('profile', { keyPath: 'id' })
      db.createObjectStore('settings')
      const games = db.createObjectStore('games', { keyPath: 'id' })
      games.createIndex('byUpdated', 'updatedAt')
      games.createIndex('byStatus', 'status')
      db.createObjectStore('analyses', { keyPath: 'gameId' })
      db.createObjectStore('puzzleProgress', { keyPath: 'puzzleId' })
      db.createObjectStore('puzzleAttempts', { keyPath: 'id', autoIncrement: true }).createIndex('byAt', 'at')
      db.createObjectStore('training', { keyPath: 'id', autoIncrement: true }).createIndex('byAt', 'at')
      db.createObjectStore('achievements', { keyPath: 'id' })
      db.createObjectStore('openingProgress', { keyPath: 'id' })
      db.createObjectStore('lessonProgress', { keyPath: 'id' })
      db.createObjectStore('coach', { keyPath: 'id', autoIncrement: true }).createIndex('byGame', 'gameId')
      db.createObjectStore('daily', { keyPath: 'day' })
      }
      if (oldVersion < 2) {
        db.createObjectStore('gameSaves', { keyPath: 'key' }).createIndex('byGame', 'gameId')
        db.createObjectStore('gameRuns', { keyPath: 'id', autoIncrement: true }).createIndex('byGame', 'gameId')
        db.createObjectStore('gameStats', { keyPath: 'gameId' })
        db.createObjectStore('dailyChallenges', { keyPath: 'key' }).createIndex('byDate', 'date')
      }
      if (oldVersion < 3) {
        for (const n of ['notes', 'tasks', 'reminders', 'alarms', 'focusSessions'] as const) db.createObjectStore(n, { keyPath: 'id' })
        db.createObjectStore('events', { keyPath: 'id' }).createIndex('byDate', 'date')
      }
      if (oldVersion < 4) {
        db.createObjectStore('conversations', { keyPath: 'id' })
        db.createObjectStore('messages', { keyPath: 'id' }).createIndex('byConv', 'conversationId')
        db.createObjectStore('agentActions', { keyPath: 'id' }); db.createObjectStore('agentContext', { keyPath: 'key' })
        db.createObjectStore('workflows', { keyPath: 'id' }); db.createObjectStore('workflowRuns', { keyPath: 'id' }).createIndex('byWorkflow', 'workflowId')
      }
      if (oldVersion < 5) {
        db.createObjectStore('tracks', { keyPath: 'id' }).createIndex('byAdded', 'addedAt')
        db.createObjectStore('playlists', { keyPath: 'id' })
        db.createObjectStore('playHistory', { keyPath: 'id' }).createIndex('byAt', 'at')
        db.createObjectStore('musicFiles', { keyPath: 'id' })
      }
      if (oldVersion < 6) db.createObjectStore('memories', { keyPath: 'id' }).createIndex('byKind', 'kind')
      if (oldVersion < 7) {
        db.createObjectStore('videos', { keyPath: 'id' })
        db.createObjectStore('videoCollections', { keyPath: 'id' })
        db.createObjectStore('watchHistory', { keyPath: 'videoId' })
      }
      if (oldVersion < 8) db.createObjectStore('activity', { keyPath: 'day' })
      if (oldVersion < 9) {
        db.createObjectStore('personalRules', { keyPath: 'id' })
        db.createObjectStore('ruleHistory', { keyPath: 'id' }).createIndex('byRule', 'ruleId')
        db.createObjectStore('dailyRoutines', { keyPath: 'id' })
        db.createObjectStore('routineCompletions', { keyPath: 'id' }).createIndex('byRoutine', 'routineId')
        db.createObjectStore('backgroundImages', { keyPath: 'id' })
      }
      if (oldVersion < 10) {
        db.createObjectStore('personProfiles', { keyPath: 'id' })
        db.createObjectStore('personNotes', { keyPath: 'id' }).createIndex('byPerson', 'personId')
        db.createObjectStore('customAssistants', { keyPath: 'id' })
      }
      if (oldVersion < 11) {
        db.createObjectStore('researchHistory', { keyPath: 'id' }).createIndex('byAt', 'at')
        db.createObjectStore('learningCollections', { keyPath: 'id' })
        db.createObjectStore('learningHistory', { keyPath: 'id' }).createIndex('byAt', 'at')
        db.createObjectStore('lifePlans', { keyPath: 'id' })
      }
      if (oldVersion < 13) {
        db.createObjectStore('shareHistory', { keyPath: 'id' }).createIndex('byAt', 'at')
        db.createObjectStore('sharedFiles', { keyPath: 'id' })
      }
      if (oldVersion < 14) {
        db.createObjectStore('budgets', { keyPath: 'id' })
        for (const n of ['budgetMembers', 'budgetPayments', 'budgetExpenses'] as const) db.createObjectStore(n, { keyPath: 'id' }).createIndex('byBudget', 'budgetId')
      }
      if (oldVersion < 15) {
        db.createObjectStore('budgetCategories', { keyPath: 'id' }).createIndex('byBudget', 'budgetId')
        db.createObjectStore('budgetSettlements', { keyPath: 'id' }).createIndex('byBudget', 'budgetId')
        for (const n of ['budgetItems', 'budgetAllocations', 'budgetReceipts'] as const) { const st = db.createObjectStore(n, { keyPath: 'id' }); st.createIndex('byBudget', 'budgetId'); st.createIndex('byExpense', 'expenseId') }
      }
      if (oldVersion < 21) for (const n of ['budgetEvents', 'budgetEntries', 'budgetPlans'] as const) db.createObjectStore(n, { keyPath: 'id' }).createIndex('byBudget', 'budgetId')
      if (oldVersion < 20) {
        db.createObjectStore('nutrition', { keyPath: 'id' }).createIndex('byOwner', 'owner')
        db.createObjectStore('nutritionPhotos', { keyPath: 'id' })
      }
      if (oldVersion < 19) {
        db.createObjectStore('offlineVideos', { keyPath: 'id' })
        db.createObjectStore('offlineParts', { keyPath: ['id', 'n'] })
      }
      if (oldVersion < 18) {
        const f = db.createObjectStore('chatFiles', { keyPath: 'id' }); f.createIndex('byConv', 'conversationId'); f.createIndex('byHash', 'hash')
        db.createObjectStore('chatBlobs', { keyPath: 'hash' })
      }
      if (oldVersion < 17) db.createObjectStore('browser', { keyPath: 'id' }).createIndex('byKind', 'kind')
      if (oldVersion < 16) db.createObjectStore('behaviour', { keyPath: 'id' }).createIndex('byKind', 'kind')
      if (oldVersion < 12) db.createObjectStore('brainSessions', { keyPath: 'id' }).createIndex('byAt', 'finishedAt')
    },
  })
  dbp = opened
  // a failed open is not remembered, or every later read would fail with it
  opened.catch(() => { if (dbp === opened) dbp = null })
  return opened
}

/** Test helper: close and forget the connection. */
export async function closeDb() {
  if (dbp) (await dbp).close()
  dbp = null
}

// ---------- profile ----------
export const PROFILE_ID = 'me'
export async function getProfile(): Promise<Profile | undefined> {
  return (await getDb()).get('profile', PROFILE_ID)
}
export async function saveProfile(p: Profile) {
  await (await getDb()).put('profile', { ...p, id: PROFILE_ID })
}

// ---------- settings ----------
export async function getSettingsRaw(): Promise<Record<string, unknown>> {
  const db = await getDb()
  const keys = await db.getAllKeys('settings')
  const out: Record<string, unknown> = {}
  for (const k of keys) out[String(k)] = await db.get('settings', k)
  return out
}
export async function saveSettingsRaw(s: Record<string, unknown>) {
  const db = await getDb()
  const tx = db.transaction('settings', 'readwrite')
  for (const [k, v] of Object.entries(s)) tx.store.put(v, k)
  await tx.done
}

// ---------- games ----------
export async function putGame(g: GameRecord) { await (await getDb()).put('games', g) }
export async function getGame(id: string) { return (await getDb()).get('games', id) }
export async function deleteGame(id: string) {
  const db = await getDb()
  const tx = db.transaction(['games', 'analyses', 'coach'], 'readwrite')
  tx.objectStore('games').delete(id)
  tx.objectStore('analyses').delete(id)
  const idx = tx.objectStore('coach').index('byGame')
  for (let c = await idx.openCursor(id); c; c = await c.continue()) await c.delete()
  await tx.done
}
export async function listGames(): Promise<GameRecord[]> {
  const all = await (await getDb()).getAllFromIndex('games', 'byUpdated')
  return all.reverse()
}
export async function getActiveGame(): Promise<GameRecord | undefined> {
  const all = await (await getDb()).getAllFromIndex('games', 'byStatus', 'active')
  return all.sort((a, b) => b.updatedAt - a.updatedAt)[0]
}

// ---------- analyses ----------
export async function putAnalysis(gameId: string, a: GameAnalysis) {
  const db = await getDb()
  await db.put('analyses', { ...a, gameId })
  const g = await db.get('games', gameId)
  if (g && !g.analysis) await db.put('games', { ...g, analysis: true })
}
export async function getAnalysis(gameId: string) { return (await getDb()).get('analyses', gameId) }

// ---------- puzzles ----------
export async function getPuzzleProgress(): Promise<PuzzleProgress[]> { return (await getDb()).getAll('puzzleProgress') }
export async function putPuzzleProgress(p: PuzzleProgress) { await (await getDb()).put('puzzleProgress', p) }
export async function addPuzzleAttempt(a: PuzzleAttempt) { await (await getDb()).add('puzzleAttempts', a) }
export async function listPuzzleAttempts(): Promise<PuzzleAttempt[]> { return (await getDb()).getAllFromIndex('puzzleAttempts', 'byAt') }

// ---------- training ----------
export async function addTraining(t: TrainingSession) { await (await getDb()).add('training', t) }
export async function listTraining(): Promise<TrainingSession[]> { return (await getDb()).getAllFromIndex('training', 'byAt') }

// ---------- achievements / progress ----------
export async function listAchievements(): Promise<AchievementRow[]> { return (await getDb()).getAll('achievements') }
export async function putAchievement(a: AchievementRow) { await (await getDb()).put('achievements', a) }
export async function listOpeningProgress(): Promise<OpeningProgress[]> { return (await getDb()).getAll('openingProgress') }
export async function putOpeningProgress(o: OpeningProgress) { await (await getDb()).put('openingProgress', o) }
export async function listLessonProgress(): Promise<LessonProgress[]> { return (await getDb()).getAll('lessonProgress') }
export async function putLessonProgress(l: LessonProgress) { await (await getDb()).put('lessonProgress', l) }

// ---------- coach ----------
export async function addCoachMessage(m: CoachMessage) { await (await getDb()).add('coach', m) }
export async function listCoachMessages(gameId?: string): Promise<CoachMessage[]> {
  const db = await getDb()
  const rows = gameId ? await db.getAllFromIndex('coach', 'byGame', gameId) : await db.getAll('coach')
  return rows.sort((a, b) => a.at - b.at)
}
export async function clearCoach(gameId?: string) {
  const db = await getDb()
  const rows = await listCoachMessages(gameId)
  const tx = db.transaction('coach', 'readwrite')
  for (const r of rows) if (r.id !== undefined) tx.store.delete(r.id)
  await tx.done
}

// ---------- daily ----------
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export async function getDaily(day = dayKey()): Promise<DailyStats> {
  return (await (await getDb()).get('daily', day)) ?? { day, practiceMs: 0, xp: 0, puzzles: 0, puzzlesSolved: 0, games: 0, lessons: 0, training: 0 }
}
export async function bumpDaily(patch: Partial<Omit<DailyStats, 'day'>>, day = dayKey()) {
  const db = await getDb()
  const cur = await getDaily(day)
  const next = { ...cur } as DailyStats
  for (const [k, v] of Object.entries(patch)) (next as unknown as Record<string, number>)[k] += v as number
  await db.put('daily', next)
  return next
}
export async function listDaily(): Promise<DailyStats[]> { return (await getDb()).getAll('daily') }

// ---------- raw dump / restore (backup) ----------
export async function dumpAll(opts: { cloud?: boolean; /** Signed-in account: chats that belong to another one stay out. */ uid?: string } = {}): Promise<Record<string, unknown[]>> {
  const db = await getDb()
  const out: Record<string, unknown[]> = {}
  for (const s of STORES) {
    if (opts.cloud && PRIVATE_STORES.has(s)) continue
    if (KV_STORES.has(s)) {
      const keys = await db.getAllKeys(s)
      out[s] = await Promise.all(keys.map(async (k) => ({ key: k, value: await db.get(s, k) })))
    } else if (s === 'nutrition') out[s] = await db.getAllFromIndex(s, 'byOwner', opts.uid ?? 'device') // a shared device: only this person's own health records
    else out[s] = await db.getAll(s)
  }
  if (opts.cloud) {
    const theirs = new Set((out.conversations as Conversation[]).filter((c) => c.owner && c.owner !== opts.uid).map((c) => c.id))
    if (theirs.size) {
      out.conversations = (out.conversations as Conversation[]).filter((c) => !theirs.has(c.id)); out.messages = (out.messages as ChatMessage[]).filter((m) => !theirs.has(m.conversationId))
      out.agentContext = (out.agentContext as AgentContextRow[]).filter((r) => !theirs.has(r.key.replace(/^ctx:/, '')))
    }
  }
  return out
}

export async function restoreAll(data: Record<string, unknown[]>, mode: 'replace' | 'merge', owner?: string) {
  const db = await getDb()
  const tx = db.transaction(STORES, 'readwrite')
  for (const s of STORES) {
    const store = tx.objectStore(s) as unknown as { clear(): Promise<void>; put(v: unknown, k?: unknown): Promise<unknown> }
    if (s === 'nutrition') {
      // An older backup says nothing about it, so it is left alone; another person's records on this device always are.
      if (!data[s] || !owner) continue
      const rows = tx.objectStore('nutrition'); if (mode === 'replace') for (const k of await rows.index('byOwner').getAllKeys(owner)) await rows.delete(k)
      for (const row of data[s]) await store.put({ ...(row as object), owner })
      continue
    }
    if (mode === 'replace') await store.clear()
    for (const row of data[s] ?? []) {
      if (KV_STORES.has(s)) {
        const r = row as { key: string; value: unknown }
        await store.put(r.value, r.key)
      } else await store.put(row)
    }
  }
  await tx.done
}

export async function wipeAll() {
  const db = await getDb()
  const tx = db.transaction(STORES, 'readwrite')
  for (const s of STORES) await tx.objectStore(s).clear()
  await tx.done
  await db.clear('musicFiles'); await db.clear('backgroundImages'); await db.clear('shareHistory'); await db.clear('sharedFiles'); await db.clear('chatFiles'); await db.clear('chatBlobs'); await db.clear('nutritionPhotos')
}
