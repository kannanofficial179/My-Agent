/**
 * ActivityStatusManager: the one place that decides what the assistant says it is doing while it works.
 * Before anything has started, the line comes from the wording of the request and only ever describes reading or thinking.
 * After that it follows real events: an action starting and being verified (pipeline.ts), a web search, an AI provider call.
 * There are no timers and no rotation, so it cannot claim to search, fetch or save something it isn't.
 */
import { create } from 'zustand'

interface ActivityState {
  /** What to show, or null when the assistant is idle. */
  text: string | null
  /** For a message with several commands in it: which one is running. */
  step: { n: number; of: number } | null
  /** How the last turn finished. 'quiet' is a stop, a reset, or a question back to the user: nothing was completed. */
  ended: Ended | null
}
export type Ended = 'ok' | 'failed' | 'quiet'
export const useActivity = create<ActivityState>(() => ({ text: null, step: null, ended: null }))

let turn = 0
/** The last real operation of this turn, and when the turn began. */
let worked: string | null = null
let startedAt = 0
const idle = (ended: Ended): ActivityState => ({ text: null, step: null, ended })
let controller = new AbortController()
/** Aborted when the user presses Stop. Network calls take it; no further action starts once it has fired. */
export const turnSignal = () => controller.signal
export const stopRequested = () => controller.signal.aborted

/** What a question is about, short enough for one status line: "who is indira gandhi?" → "indira gandhi". Null if it names nothing. */
export function topicOf(message: string): string | null {
  let t = message.trim().replace(/[?!.\s]+$/, '')
  for (let prev = ''; prev !== t;) {
    prev = t
    t = t.replace(/^(?:please|can you|could you|tell me|explain|describe|define|give me|more|about|who|what|where|when|why|which|how)(?:['’]s)?\b\s*/i, '')
      .replace(/^(?:is|are|was|were|does|do|did|can i|can|to|the|an?)\b\s*/i, '')
  }
  t = t.replace(/\s+/g, ' ')
  if (!t || /^(?:this|that|it|he|she|him|her|they|them|me|you)$/i.test(t)) return null
  return t.length > 38 ? `${t.slice(0, 37).trimEnd()}…` : t
}

/** The wording-based line shown until a real operation reports in. */
export function intentStatus(message: string): string {
  const t = message.toLowerCase().trim()
  if (/^what(?:['’]?s| is)? (?:the )?(?:time|date|day)\b/.test(t)) return /time/.test(t) ? 'Checking the time…' : 'Checking the date…'
  const open = /^(?:open|go to|take me to) (?:the |my )?([\p{L} ]{2,30})$/u.exec(t)
  if (open) return `Opening ${open[1]}…`
  if (/^(?:try again|retry|again|continue|go on|do it again)\b/.test(t)) return 'Resolving your follow-up request…'
  if (/\b(?:automation|workflow|every (?:day|morning|evening|night|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|whenever)\b/.test(t)) return 'Understanding your workflow…'
  if (/\b(?:this|current) (?:page|screen)\b|\bwhere (?:is|are|can i)\b|\bhere\b|\bintha\b|\benga\b/.test(t)) return 'Checking this screen…'
  if (/\bconnected\b/.test(t)) return 'Checking connection status…'
  if (/^(?:and|also|now)\b|^(?:\w+ ){0,3}(?:it|that|them)$/.test(t)) return 'Checking the conversation context…'
  if (/(?:\band then\b|\bthen\b|,.*\band\b)/.test(t)) return 'Breaking down your request…'
  if (/^(?:why|how|what|explain|which|who|when|where|tell me|define|describe)\b|\?$/.test(t)) { const about = topicOf(message); return about ? `Thinking about “${about}”…` : 'Analysing your question…' }
  return 'Understanding your request…'
}

const RUNNING: Record<string, string> = {
  // music
  playMusic: 'Discovering songs…', searchMusic: 'Searching the music library…', searchMusicLibrary: 'Searching the music library…',
  nextTrack: 'Preparing your next track…', previousTrack: 'Going back a track…', pauseMusic: 'Pausing playback…', resumeMusic: 'Resuming playback…', stopMusic: 'Stopping playback…',
  generateMusicQueue: 'Building your music queue…', setMusicMood: 'Matching your music preferences…', playSimilarTracks: 'Matching your music preferences…',
  analyseAvailableTracks: 'Analysing song metadata…', classifyMusicMood: 'Analysing song metadata…',
  createMusicPlaylist: 'Preparing your playlist…', createPlaylist: 'Preparing your playlist…', createSimilarPlaylist: 'Preparing your playlist…', playPlaylist: 'Starting playback…',
  createArtistPlaylist: 'Finding matching artists…', showSoundtrack: 'Exploring the soundtrack…', addSoundtrackToPlaylist: 'Exploring the soundtrack…', addMissingTracks: 'Looking for the missing songs…',
  addSongToPlaylist: 'Looking for the best match…', addYouTubeLink: 'Retrieving the song details…', removeSongFromPlaylist: 'Updating your playlist…',
  getListeningHistory: 'Checking your listening history…', getMonthlyPlays: 'Checking your listening history…',
  // video
  getStreamingStatus: 'Checking playback availability…', searchYouTubeVideos: 'Searching for videos…', getVideoDetails: 'Retrieving video information…',
  playLearningVideo: 'Loading your selected video…', saveLearningVideo: 'Saving the video…', createLearningCollection: 'Creating your collection…',
  addVideoToCollection: 'Updating your video playlist…', removeVideoFromCollection: 'Updating your video playlist…', playCollection: 'Preparing the video player…',
  // images
  generateImage: 'Generating your image…', generateImagePaid: 'Generating your image…',
  // mail, calendar, plugins
  checkGmail: 'Retrieving your emails…', checkNewMail: 'Retrieving your emails…', readMailFrom: 'Reading the selected email…', searchMail: 'Searching your inbox…',
  checkGoogleCalendar: 'Retrieving your calendar…', getWeather: 'Retrieving the weather…', convertCurrency: 'Retrieving the exchange rate…',
  // tasks, notes, reminders
  searchTasks: 'Retrieving your tasks…', createTask: 'Creating your new task…', updateTask: 'Updating task details…', completeTask: 'Updating task details…', deleteTask: 'Deleting the task…',
  searchNotes: 'Searching your notes…', createNote: 'Saving your note…', updateNote: 'Saving your changes…', deleteNote: 'Deleting the note…', deleteAllNotes: 'Deleting your notes…',
  createReminder: 'Preparing your reminder…', snoozeReminder: 'Updating your reminder…', listReminders: 'Retrieving your reminders…', remindBeforeTaskDue: 'Preparing your reminder…',
  scheduleAlarm: 'Setting your alarm…', createCalendarEvent: 'Organising your calendar…', applyDayPlan: 'Organising your calendar…',
  startFocusSession: 'Starting your focus session…', stopFocusSession: 'Stopping your focus session…',
  // automations
  createWorkflow: 'Designing your automation…', saveWorkflowDraft: 'Saving your automation…', activateWorkflow: 'Preparing the automation…', updateWorkflow: 'Saving your automation…',
  runWorkflow: 'Executing your automation…', runAdhocWorkflow: 'Coordinating multiple actions…', retryWorkflow: 'Recovering from the previous error…',
  listWorkflows: 'Checking your automations…', getWorkflowStatus: 'Checking your automations…',
  // research
  searchWeb: 'Searching for relevant information…', retrieveWebPage: 'Reading the source…', browseWeb: 'Inspecting the browser…', compareSources: 'Comparing search results…', summarizeResearch: 'Organising the findings…', getResearchSources: 'Retrieving your sources…',
  // app
  searchApplication: 'Searching your app…', navigateTo: 'Opening the page…', changeTheme: 'Applying your selected theme…', setThemeAutomation: 'Configuring the schedule…', updateSettings: 'Saving your changes…',
  getApiUsageReport: 'Retrieving API usage information…', getDailyProgress: 'Reviewing your progress…', getWeeklyProgress: 'Reviewing your progress…', showDailySummary: 'Reviewing your day…', showWeeklyReport: 'Preparing your report…',
  summarizeCompletedTasks: 'Preparing your report…', aiAssist: 'Preparing a response…',
  // memory, people, life
  rememberFact: 'Saving that to memory…', forgetMemory: 'Updating what I remember…', listMemories: 'Checking what I remember…',
  getPersonProfiles: 'Checking your people…', getCommunicationGuidance: 'Preparing suggestions…', getRules: 'Checking your rules…', getDailyRoutines: 'Checking your routines…',
  createLifePlan: 'Building your plan…', generateLearningPath: 'Building your learning path…', reviewPersonalProgress: 'Reviewing your progress…',
  // games
  startChessMatch: 'Setting up the board…', makeChessMove: 'Playing your move…', requestChessHint: 'Evaluating possible moves…', analyseChessGame: 'Analysing your game…', explainLastChessMove: 'Analysing the last move…',
  openGame: 'Opening the game…', startGame: 'Opening the game…', switchGame: 'Opening the game…', resumeGame: 'Restoring your game…', generatePuzzle: 'Preparing your puzzle…',
}

const PLUGIN_NAME: Record<string, string> = { gmail: 'Gmail', zoho: 'Zoho Mail', github: 'GitHub', todoist: 'Todoist' }

/** The line for an action that is now actually running. */
export function actionStatus(name: string, params?: unknown): string {
  if (name === 'readPlugin' || name === 'writePlugin') {
    const id = String((params as { plugin?: unknown } | null)?.plugin ?? '')
    if (name === 'readPlugin' && /mail|zoho/i.test(id)) return 'Retrieving your emails…'
    const who = PLUGIN_NAME[id] ?? 'the connected app'
    return name === 'readPlugin' ? `Retrieving data from ${who}…` : `Sending your changes to ${who}…`
  }
  return RUNNING[name] ?? 'Working on your request…'
}
export const verifyStatus = (name: string) => (/workflow/i.test(name) ? 'Verifying workflow results…' : 'Checking whether the action succeeded…')

/** A message from the user is being handled. Call the returned function when the reply is ready, whatever the outcome. */
export function beginTurn(message: string): (ended?: Ended) => void {
  const mine = ++turn
  controller = new AbortController()
  worked = null; startedAt = Date.now()
  useActivity.setState({ text: intentStatus(message), step: null, ended: null })
  return (ended = 'ok') => { if (mine === turn) useActivity.setState(idle(ended)) }
}

/**
 * On-device actions finish in milliseconds, before the working line has even faded in. Every reply keeps it up for a
 * moment, naming the operation that really ran (or the wording-based line if none did). Stop ends the wait at once.
 */
export async function settle(min = 1100): Promise<void> {
  const left = startedAt + min - Date.now()
  if (left <= 0 || controller.signal.aborted || useActivity.getState().text === null) return
  if (worked) useActivity.setState({ text: worked })
  const signal = controller.signal
  await new Promise<void>((resolve) => {
    const done = () => { clearTimeout(t); signal.removeEventListener('abort', done); resolve() }
    const t = setTimeout(done, left)
    signal.addEventListener('abort', done)
  })
}
/** The conversation was reset or abandoned: drop the line at once. */
export function cancelActivity() { turn++; controller.abort(); useActivity.setState(idle('quiet')) }

/** Show `text` for exactly as long as `work` takes. Does nothing outside a chat turn (automations run silently). */
export async function during<T>(text: string, work: () => Promise<T>): Promise<T> {
  const mine = turn, before = useActivity.getState().text
  if (before === null) return work()
  useActivity.setState({ text })
  if (!/^(?:Verifying|Checking whether)/.test(text)) worked = text
  try { return await work() } finally {
    if (mine === turn && useActivity.getState().text === text) useActivity.setState({ text: before })
  }
}
/** Shows a real step of a longer operation (an image being made). Does nothing outside a chat turn. */
export function setActivity(text: string) {
  if (useActivity.getState().text === null) return
  useActivity.setState({ text }); if (!/^(?:Verifying|Checking whether)/.test(text)) worked = text
}
export function atStep(n: number, of: number) {
  if (useActivity.getState().text !== null) useActivity.setState({ step: { n, of } })
}
