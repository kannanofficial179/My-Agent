import type { GameAnalysis } from '@/lib/analysis'
import type { Result, EndReason } from '@/lib/chessUtils'

export interface Profile {
  id: string
  name: string
  color: string               // avatar accent
  createdAt: number
  rating: number              // local rating vs the AI (not an official Elo)
  ratingPeak: number
  puzzleRating: number
  xp: number
  streak: { current: number; best: number; lastDay: string | null }
  puzzleStreak: { current: number; best: number }
  weeklyGoalMinutes: number
}

export interface Settings {
  theme: import('@/theme/engine').ThemeMode
  /** Colours, shapes and icons chosen in Settings → Personalize. Absent means Hobbay as designed. */
  personal?: import('@/theme/engine').Personalization
  sound: boolean
  volume: number
  boardTheme: 'midnight' | 'classic' | 'emerald' | 'amethyst' | 'walnut'
  showCoordinates: boolean
  showLegalMoves: boolean
  highlightLastMove: boolean
  animations: boolean
  autoSave: boolean
  confirmResign: boolean
  defaultLevel: number
  defaultPersonality: string
  analysisDepth: number
  reducedMotion: boolean
  // ---- multi-game platform ----
  defaultGame: string            // 'dashboard' or a game id
  favorites: string[]
  hiddenGames: string[]
  gameSound: boolean
  gameDifficulty: 'easy' | 'medium' | 'hard'
  timed: boolean                 // show/track timers in puzzle games
  hints: boolean
  dailyGoalMinutes: number
  preferredCategories: string[]
  reminders: boolean             // in-app reminder when the daily goal is unmet
  language: 'en'
  // ---- personal assistant ----
  displayMode: 'standard' | 'fullscreen'
  agentHistory: boolean          // keep chat history on this device
  chatRecall: boolean            // let a chat look in earlier chats and their files when asked about them
  agentWebSearch: boolean        // consent: allow the assistant to look things up online
  agentAutoFetch: boolean        // consent: fetch missing songs from YouTube without asking each time ("Web Fetch")
  // music discovery (only ever runs while Web Fetch is on)
  musicAutoCurate: boolean; musicAutoRefresh: boolean; musicAutoAdd: boolean; musicArtwork: boolean; musicWifiOnly: boolean
  /** Songs that keep the feeling follow when the queue ends. */ musicAutoplay: boolean; /** One song fades out and the next fades in. */ musicBlend: boolean
  musicLanguage: 'tamil' | 'hindi' | 'telugu' | 'malayalam' | 'english'
  agentOnlineEnabled: boolean    // consent: use an optional online AI provider
  agentOnlineUrl: string
  agentOnlineModel: string
  agentShareData: boolean        // consent: let the online provider see app data (notes/tasks). Default OFF.
  agentShareFiles: boolean       // consent: let the online provider read files added to a chat. Default OFF.
  agentSpeak: boolean
  agentLang: string
  homeGame: string               // game shown in the dashboard's Games section
  alarmSound: boolean
  systemNotifications: boolean   // optional OS notifications while the app is open
  focusMinutes: number
  // ---- assistant personality, memory and automation times ----
  replyLang: 'auto' | 'en' | 'thanglish' | 'ta'   // language Hobbay answers in (auto = same as you)
  replyStyle: 'friendly' | 'brief'
  learnPrefs: boolean                              // remember preferences (like your language) automatically
  timezone: string                                 // IANA zone used for "tomorrow morning" and schedules
  nightModeTime: string                            // dark mode automation default (HH:MM)
  automationsPaused: boolean                       // master switch: nothing automatic runs while true
  savedTemplates: import('@/agent/workflow/templates').Template[]   // the person's own workflow templates
  morningModeTime: string                          // light mode automation default (HH:MM)
  morningReminderTime: string                      // "morning" reminders ring at this time; empty = ask each time
  afternoonReminderTime: string
  eveningReminderTime: string
  // ---- optional Streaming (video) module ----
  streamingEnabled: boolean
  watchHistoryOn: boolean
  continueWatchingOn: boolean
  savePositionOn: boolean
  streamDest: 'ask' | 'device' | 'cloud'
  streamWifiOnly: boolean
  streamKeepDone: boolean        // finished videos stay in Continue Watching
  streamSync: boolean            // where a cloud video was left is kept with the account
  streamTidy: boolean            // clear leftovers of cancelled and failed downloads (never a finished one)
  // ---- transformation effects (Bobo's orb) ----
  fxEnabled: boolean
  fxIntensity: 'subtle' | 'normal' | 'cinematic'
  fxReduceMotion: boolean
  // ---- Driving Mode: read through cleanPrefs in src/driving/prefs.ts ----
  drive: Partial<import('@/driving/prefs').DrivePrefs>
  /** Switches and reminder times only; health records are never kept in settings. */
  nutrition: Partial<import('@/nutrition/prefs').NutritionPrefs>
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'light', sound: true, volume: 0.6, boardTheme: 'walnut', showCoordinates: true,
  showLegalMoves: true, highlightLastMove: true, animations: true, autoSave: true,
  confirmResign: true, defaultLevel: 3, defaultPersonality: 'coach', analysisDepth: 12, reducedMotion: false,
  defaultGame: 'dashboard', favorites: ['chess'], hiddenGames: [], gameSound: true, gameDifficulty: 'medium', timed: true, hints: true,
  dailyGoalMinutes: 15, preferredCategories: [], reminders: false, language: 'en',
  agentHistory: true, chatRecall: true, agentWebSearch: false, agentAutoFetch: false, musicAutoCurate: true, musicAutoRefresh: false, musicAutoAdd: false, musicArtwork: true, musicWifiOnly: false, musicAutoplay: true, musicBlend: true, musicLanguage: 'tamil', agentOnlineEnabled: false, agentOnlineUrl: 'https://api.openai.com/v1', agentOnlineModel: 'gpt-4o-mini', agentShareData: false, agentShareFiles: false, agentSpeak: false, agentLang: 'en-US',
  displayMode: 'fullscreen', homeGame: 'chess', alarmSound: true, systemNotifications: false, focusMinutes: 25,
  replyLang: 'auto', replyStyle: 'friendly', learnPrefs: true, timezone: 'Asia/Kolkata', nightModeTime: '19:00', automationsPaused: false, savedTemplates: [], morningModeTime: '07:00', morningReminderTime: '', afternoonReminderTime: '', eveningReminderTime: '',
  streamingEnabled: false, watchHistoryOn: true, continueWatchingOn: true, savePositionOn: true, streamDest: 'ask', streamWifiOnly: false, streamKeepDone: false, streamSync: true, streamTidy: true,
  fxEnabled: true, fxIntensity: 'normal', fxReduceMotion: false, drive: {}, nutrition: {},
}

export interface PlayerInfo { name: string; kind: 'human' | 'ai'; levelId?: number; personality?: string }

export interface GameRecord {
  id: string
  createdAt: number
  updatedAt: number
  mode: 'ai' | 'local'
  status: 'active' | 'finished'
  white: PlayerInfo
  black: PlayerInfo
  playerColor: 'w' | 'b' | null    // null for local two-player
  startFen: string
  fen: string
  sans: string[]
  pgn: string
  result: Result
  reason: EndReason
  rated: boolean
  timeControl: { baseMs: number; incMs: number } | null
  clocks: { w: number; b: number } | null
  durationMs: number
  ratingDelta?: number
  analysis?: boolean              // hint flag: an analysis exists
}

export interface PuzzleProgress {
  puzzleId: string
  solved: boolean
  attempts: number
  failures: number
  bestTimeMs?: number
  lastAt: number
}
export interface PuzzleAttempt {
  id?: number
  puzzleId: string
  at: number
  solved: boolean
  timeMs: number
  hints: number
  ratingBefore: number
  ratingAfter: number
  themes: string[]
}
export interface TrainingSession {
  id?: number
  module: string
  at: number
  total: number
  correct: number
  timeMs: number
  difficulty: number
}
export interface AchievementRow { id: string; unlockedAt: number }
export interface OpeningProgress { id: string; learned: boolean; practiceRuns: number; bestScore: number; lastAt: number }
export interface LessonProgress { id: string; completedAt: number; stepsDone: number }
export interface CoachMessage { id?: number; gameId?: string; at: number; role: 'user' | 'coach'; text: string }
export interface DailyStats {
  day: string                     // YYYY-MM-DD
  practiceMs: number
  xp: number
  puzzles: number
  puzzlesSolved: number
  games: number
  lessons: number
  training: number
}

export type { GameAnalysis }

/** A saved, resumable game session (one slot per key, e.g. 'sudoku' or 'sudoku:daily:2026-12-06'). */
export interface GameSave { key: string; gameId: string; state: unknown; status: 'active' | 'done'; updatedAt: number; label?: string }
export interface GameRun { id?: number; gameId: string; at: number; level: string; won: boolean; score?: number; timeMs: number; moves?: number; accuracy?: number; daily?: string }
export interface LevelBest { completed: number; played: number; bestTimeMs?: number; bestMoves?: number; bestScore?: number }
export interface GameStats {
  gameId: string; played: number; completed: number; totalMs: number; lastAt: number
  bestScore?: number; bestTimeMs?: number; bestMoves?: number
  accuracySum: number; accuracyN: number
  byLevel: Record<string, LevelBest>
  top: Record<string, { timeMs: number; at: number }[]>   // local leaderboard per level (fastest wins)
}
export interface DailyChallengeRow { key: string; date: string; type: string; done: boolean; timeMs: number; accuracy?: number; score?: number; at: number }

// ---------- Personal Assistant ----------
export interface Note { id: string; title: string; body: string; /** Photos attached to the note: small JPEG data URLs, kept on this device with the note. */ images?: string[]; pinned: boolean; createdAt: number; updatedAt: number }
export interface Task { id: string; title: string; details?: string; due?: string; dueTime?: string; priority: 'low' | 'normal' | 'high'; deadline: boolean; done: boolean; doneAt?: number; /** XP for finishing it was given once; un-ticking and ticking again gives none. */ rewarded?: boolean; createdAt: number }
export interface Reminder { id: string; title: string; at: number; repeat: 'none' | 'daily' | 'weekly'; done: boolean; firedAt?: number; createdAt: number }
export interface Alarm { id: string; label: string; time: string; days: number[]; enabled: boolean; lastFiredKey?: string; snoozeUntil?: number; createdAt: number }
export interface CalEvent { id: string; title: string; date: string; start?: string; end?: string; details?: string; createdAt: number }
export interface FocusSession { id: string; startedAt: number; plannedMs: number; actualMs: number; label?: string; completed: boolean }

// ---------- Agent (assistant + workflows) ----------
export interface Conversation {
  id: string; title: string; createdAt: number; updatedAt: number
  /** The person named it, so it is never renamed from what is said. */ titleEdited?: boolean
  pinned?: boolean; archived?: boolean; folder?: string
  /** Signed-in account it belongs to. Absent: made on this device while signed out. */ owner?: string
  /** What the person took out of the context: "file:ID", "memory:ID", "conv:ID" or "messages". */ excluded?: string[]
  /** What the AI provider reported for the last request it answered here. */ usage?: { model: string; input?: number; output?: number; total?: number; at: number }
}
export interface ChatCard { /** A guide, diagram, comparison or pictures, complete, so it is still there after a refresh. */ visual?: import('@/visual/types').Visual; kind: string; title: string; lines?: string[]; link?: string; /** Picture shown at the top of the card (https only). */ image?: string; tone?: 'ok' | 'warn' | 'info'; /** An app audit: the card shows its live checklist. */ auditId?: string; /** Files that can be downloaded from the card (mail attachments). `ref` is opaque to the card. */ attachments?: { name: string; size?: number; ref: string }[] }
export interface ChatMessage { id: string; conversationId: string; role: 'user' | 'assistant'; text: string; at: number; cards?: ChatCard[]; source?: 'local' | 'app' | 'online' | 'knowledge'; pendingConfirm?: boolean
  /** Files sent with it, or made by it. */ files?: string[]
  /** Where in the files an answer came from. */ sources?: import('@/files/types').Source[]
  /** What was really done for this reply, in order. */ did?: { text: string; ok: boolean; ms: number; error?: string }[]
  /** How long that took from sending to having the answer, in ms. */ took?: number
  /** What it was about, so the conversation can be picked up from the messages alone. */ topic?: { title: string; id?: string; by: string }; aspect?: string; acted?: boolean
  /** Files whose text the AI provider had when it wrote this. */ drew?: string[]
  /** Brought in from another conversation. */ recalled?: import('@/files/types').Recall[]
  feedback?: 'up' | 'down'; failed?: boolean
  /** Who worded it. */ engine?: 'device' | 'provider'
  /** Stopped part-way: what is there is what had arrived. */ partial?: boolean
}
export interface AgentActionLog { id: string; at: number; action: string; risk: 'low' | 'normal' | 'high'; ok: boolean; params?: string; message: string; source: 'chat' | 'workflow' | 'voice' }
export interface AgentContextRow { key: string; value: unknown; updatedAt: number }
export type StepStatus = 'pending' | 'running' | 'waiting' | 'completed' | 'failed' | 'paused' | 'cancelled' | 'skipped'
export interface WorkflowStep {
  id: string; action: string; params: Record<string, unknown>; dependsOn: string[]
  /** Wait this long after the steps it depends on before running. */ delayMin?: number
  /** Where branches meet: run once any one of them completed (default: all must). */ join?: 'any'
  /** The person's own words for a part the app couldn't turn into an action. Blocks activation until replaced. */ unresolved?: string
  /** Where the canvas drew it. */ pos?: { x: number; y: number }
  when?: { source: 'step' | 'query' | 'state'; ref: string; path?: string; op: 'eq' | 'neq' | 'gt' | 'lt' | 'in'; value: unknown }
  awaitEvent?: { event: string; filter?: Record<string, unknown> }
  retry?: { max: number; delayMs: number }
  label?: string
}
/** Things the assistant remembers about the user. Not reminders: a reminder fires at a time, a memory is just known. */
export interface Memory { id: string; kind: 'preference' | 'routine' | 'fact' | 'temporary'; key: string; value: string; source: 'you' | 'learned'; createdAt: number; updatedAt: number
  /** Earlier values, newest first. */ previous?: { value: string; at: number }[]
  /** What was actually said. */ statement?: string
  /** Passing information is dropped after this time. */ expiresAt?: number
  /** Signed-in account it belongs to; absent means this device. */ owner?: string }

export type WorkflowTrigger = { type: 'manual' } | { type: 'event'; event: string; filter?: Record<string, unknown> } | { type: 'schedule'; time: string; days: number[]; tz?: string } | { type: 'once'; at: number } | { type: 'monthly'; time: string; day: number; tz?: string }
export interface Workflow {
  /** Still being put together: never runs until it is activated. */ draft?: boolean
  /** Where the canvas drew the trigger. */ triggerPos?: { x: number; y: number }
  /** Nothing fires before this moment. */ startAt?: number
  /** When it was last switched on; things that happened earlier never trigger it. */ activatedAt?: number
  limits?: { maxRunsPerDay?: number; endDate?: string }
  /** Failed runs in a row; three switch the workflow off (`pausedReason` says why). */ failStreak?: number
  pausedReason?: string
  version?: number
  id: string; name: string; description?: string; enabled: boolean; trigger: WorkflowTrigger; steps: WorkflowStep[]; createdAt: number; updatedAt: number; nextRunAt?: number; lastRunAt?: number; lastStatus?: string; source?: string }
export interface StepRun { stepId: string; status: StepStatus; startedAt?: number; finishedAt?: number; attempts: number; result?: unknown; message?: string; error?: string; approval?: boolean; approved?: boolean
  /** What the action was given (long text shortened). */ input?: string
  /** True when the app independently confirmed the effect. */ verified?: boolean
  /** A delayed step waits until this moment. */ resumeAt?: number
  /** Waiting for a plugin to be connected. */ blocked?: boolean }
export interface WorkflowRun { id: string; workflowId: string; workflowName: string; startedAt: number; finishedAt?: number; status: 'running' | 'waiting' | 'blocked' | 'paused' | 'completed' | 'failed' | 'cancelled'; steps: StepRun[]; trigger: string; idempotencyKey: string; summary?: string; payload?: unknown; def?: Workflow }

// ---------------- music ----------------
export interface Track {
  id: string; kind: 'youtube' | 'local'; title: string; artist?: string; album?: string
  addedAt: number; favourite: boolean; playCount: number; lastPlayedAt?: number
  durationMs?: number
  /** YouTube reference (the original URL is kept; nothing is downloaded). */
  url?: string; ytVideoId?: string; ytListId?: string; ytStart?: number
  /** Local audio: key into `musicFiles`. */
  fileId?: string; mime?: string; size?: number; fileName?: string
  /** Who wrote the music, when known (a singer is not a composer). */
  composer?: string; lyricist?: string
  /** Small data: URL (<= ~60 KB) taken from the file's embedded cover art. */
  artwork?: string
  /** Optional descriptive metadata the user (or a file's tags) supplied. Used for mood matching when present. */
  genre?: string; language?: string; tags?: string[]; bpm?: number
  /** Measured from a file on this device: how loud and busy it is, 0–1. `measured`: it was tried, whatever came of it. */
  energy?: number; measured?: boolean
  /** The user's own corrections: "this is / is not a Mass song". They outrank any estimate. */
  userMoods?: Record<string, 'yes' | 'no'>
  /** "Don't play this again": never recommended (you can still play it yourself). */
  blocked?: boolean
  /** Found by a music search; it joins the library the first time it is played. */
  discovered?: boolean
}
/** A song a soundtrack is known to contain; `trackId` only when Hobbay has something that plays it. */
export type Availability = 'AVAILABLE' | 'SEARCH_REQUIRED' | 'SOURCE_NOT_FOUND' | 'EMBEDDING_UNAVAILABLE' | 'TEMPORARILY_UNAVAILABLE' | 'METADATA_UNVERIFIED' | 'API_ERROR'
/** One song a soundtrack lists. `url` is where the name came from (Wikipedia); what plays it is the track `trackId` points to. */
export interface SoundtrackEntry { title: string; singers?: string; lyricist?: string; composer?: string; durationMs?: number; trackId?: string; movie?: string; page?: string; year?: number; language?: string; url?: string
  /** Why it can't be played, from the last attempt. */ status?: Availability; reason?: string; checkedAt?: number }
export interface Playlist {
  id: string; name: string; trackIds: string[]; favourite: boolean; createdAt: number; updatedAt: number; description?: string
  kind?: 'movie' | 'composer' | 'singer'
  /** The film or person it is about. */ entity?: string
  /** Wikipedia article and the page the track list was read from. */ wiki?: string; sourceUrl?: string
  composer?: string
  expected?: SoundtrackEntry[]
  /** Cover, with where it came from and its licence. */ art?: { url: string; source: string; license?: string; credit?: string; provider?: 'commons' | 'tmdb'; about?: string; checkedAt?: number
    /** Where to place the square cut, when you set it yourself. */ focal?: { x: number; y: number } }
  /** The missing songs you said no to, so you aren't asked again. */ declined?: string
  /** Made and maintained by Hobbay, not by you. */ auto?: boolean
  language?: string; status?: 'fetching' | 'partial' | 'complete'; discoveredAt?: number
  /** When a picture was last looked for, and with which sources. */ artAt?: number; artWith?: 'free' | 'tmdb' | 'tmdb2'
  /** Songs you took out: never put back automatically. */ removed?: string[]
}
export interface PlayEvent { id: string; trackId: string; at: number; title: string; kind: 'youtube' | 'local' }
export interface MusicFile { id: string; blob: Blob; name: string; addedAt: number }

// ---------- streaming (YouTube videos are only ever embedded; only a person's own or authorised files can be downloaded) ----------
export type VideoCategory = 'movie' | 'serial' | 'other'
/** Where a video that isn't on YouTube comes from: a file of this device, the person's own cloud, or a direct link they may download. */
export type VideoSource = 'file' | 'cloud' | 'link'
export interface Video { id: string; /** Empty when it isn't a YouTube video. */ youtubeVideoId: string; /** Absent for YouTube. */ source?: VideoSource
  /** The file itself, as measured. `size` 0: not known yet. */ file?: { name: string; mime: string; size: number; modifiedAt?: number; width?: number; height?: number }
  /** Its copy in the person's cloud. Only true while the cloud library lists that id. */ cloudId?: string; /** The account a cloud video belongs to. */ owner?: string
  /** A small picture taken from the file itself. */ art?: string
  /** Typed by the person, never guessed. */ description?: string; year?: number; genre?: string; language?: string
  /** For a film Bobo found: the page it came from, and why it may be kept. */ origin?: { page: string; licence: string; licenceUrl?: string; film?: string; at: number }
  /** Its site lets no web page read the file, so it comes through the live browser on this computer. */ via?: 'live'
  title: string; channel?: string; sourceUrl: string; durationSec?: number; category: VideoCategory; createdAt: number; updatedAt: number; /** The owner refuses playback inside other apps, or it was removed. */ blocked?: boolean }
export type CollectionType = 'serial' | 'movie' | 'playlist' | 'custom'
export interface CollectionItem { videoId: string; season?: number; episode?: number }
export interface VideoCollection { id: string; name: string; description?: string; type: CollectionType; coverVideoId?: string; sourceListId?: string; items: CollectionItem[]; lastVideoId?: string; createdAt: number; updatedAt: number }
/** One row per video, so history never holds duplicates. */
export interface WatchEntry { videoId: string; positionSec: number; durationSec: number; lastWatchedAt: number; completed: boolean; hidden?: boolean; /** The kind of device it was last watched on. */ device?: string }

export type OfflineStatus = 'waiting' | 'preparing' | 'downloading' | 'paused' | 'resuming' | 'checking' | 'completed' | 'failed' | 'cancelled' | 'nospace'
/** A copy of one video kept on this device. Its bytes are in `offlineParts`; `got` always equals what is really stored there. */
export interface OfflineVideo {
  /** The video's id, so a video can never be stored twice. */ id: string
  /** The account it belongs to; empty for a file of this device. */ owner: string
  title: string; name: string; mime: string; size: number; got: number; parts: number; status: OfflineStatus; from: VideoSource; cloudId?: string; url?: string
  /** What the source said about its version, to notice a changed file when carrying on. */ version?: string
  modifiedAt: number; at: number; doneAt?: number; error?: string
  /** Why it is paused. */ why?: 'you' | 'network' | 'wifi' | 'closed' | 'file' | 'browser'
  via?: 'live'
  /** Whether this browser could open it once stored. */ opens?: boolean; art?: string; duration?: number; width?: number; height?: number; category: VideoCategory
}

export type ActivityKind = 'music' | 'movie' | 'serial' | 'other'
/** Milliseconds actually played on one day, by kind and by item. */
export type ActivityDay = { day: string; items: Record<string, { title: string; kind: ActivityKind; ms: number }> } & Record<ActivityKind, number>
