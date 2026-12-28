/**
 * DynamicActivityNarrator: turns what is really happening into a sentence. It is given an event (an action that started, finished
 * or failed, with its safe details and its real result) and builds the words from the action's own name, so a new action can be
 * described without anybody writing a line for it. It asks no AI, and it can only mention names and counts that are in the event.
 */
export type Stage = 'UNDERSTANDING' | 'PLANNING' | 'SEARCHING' | 'RETRIEVING' | 'READING' | 'ANALYSING' | 'COMPARING' | 'CALCULATING' | 'WRITING' | 'CREATING' | 'EXECUTING' | 'VERIFYING' | 'COMPLETED' | 'FAILED' | 'WAITING_FOR_USER'
/** Where the work happens, which decides what a long wait is blamed on. */
export type Via = 'device' | 'web' | 'provider' | 'service'

type Verb = { ing: string; past: string; stage: Stage; /** What to confirm afterwards. */ check?: string; via?: Via }
const v = (ing: string, past: string, stage: Stage, check?: string): Verb => ({ ing, past, stage, check })
const VERBS: Record<string, Verb> = {
  get: v('Checking', 'Checked', 'RETRIEVING'), list: v('Going through', 'Went through', 'RETRIEVING'), show: v('Bringing up', 'Brought up', 'RETRIEVING'), check: v('Checking', 'Checked', 'RETRIEVING'), read: v('Reading', 'Read', 'READING'), retrieve: v('Reading', 'Read', 'READING'),
  upload: v('Uploading', 'Uploaded', 'EXECUTING', 'arrived'), download: v('Downloading', 'Downloaded', 'EXECUTING', 'is on this device'), trash: v('Moving to Trash:', 'Moved to Trash:', 'EXECUTING', 'is in Trash'),
  find: v('Finding', 'Looked for', 'SEARCHING'), search: v('Searching', 'Searched', 'SEARCHING'), browse: v('Browsing', 'Browsed', 'SEARCHING'), explain: v('Working out', 'Worked out', 'ANALYSING'), analyse: v('Analysing', 'Analysed', 'ANALYSING'), classify: v('Sorting', 'Sorted', 'ANALYSING'), review: v('Reviewing', 'Reviewed', 'ANALYSING'), compare: v('Comparing', 'Compared', 'COMPARING'), convert: v('Converting', 'Converted', 'CALCULATING'),
  summarize: v('Summing up', 'Summed up', 'WRITING'), request: v('Working out', 'Worked out', 'ANALYSING'), create: v('Creating', 'Created', 'CREATING', 'was saved'), generate: v('Creating', 'Created', 'CREATING', 'is ready'), revise: v('Updating', 'Updated', 'WRITING', 'was saved'), add: v('Adding', 'Added', 'CREATING', 'was added'), save: v('Saving', 'Saved', 'CREATING', 'was saved'), record: v('Recording', 'Recorded', 'CREATING', 'was saved'), remember: v('Remembering', 'Remembered', 'CREATING', 'was saved'),
  update: v('Updating', 'Updated', 'EXECUTING', 'was saved'), change: v('Changing', 'Changed', 'EXECUTING', 'changed'), set: v('Setting', 'Set', 'EXECUTING', 'was set'), mark: v('Marking', 'Marked', 'EXECUTING', 'was saved'), delete: v('Deleting', 'Deleted', 'EXECUTING', 'is gone'), remove: v('Removing', 'Removed', 'EXECUTING', 'is gone'), clear: v('Clearing', 'Cleared', 'EXECUTING', 'is empty'), forget: v('Forgetting', 'Forgot', 'EXECUTING', 'is gone'), complete: v('Completing', 'Completed', 'EXECUTING', 'is marked done'),
  schedule: v('Scheduling', 'Scheduled', 'CREATING', 'was set'), reschedule: v('Moving', 'Moved', 'EXECUTING', 'was moved'), snooze: v('Snoozing', 'Snoozed', 'EXECUTING', 'was moved'), remind: v('Setting', 'Set', 'CREATING', 'was set'), apply: v('Applying', 'Applied', 'EXECUTING', 'was saved'), start: v('Starting', 'Started', 'EXECUTING', 'has started'), restart: v('Restarting', 'Restarted', 'EXECUTING', 'has started'), stop: v('Stopping', 'Stopped', 'EXECUTING', 'has stopped'), run: v('Running', 'Ran', 'EXECUTING', 'has run'), retry: v('Retrying', 'Retried', 'EXECUTING', 'has run'),
  pause: v('Pausing', 'Paused', 'EXECUTING', 'is paused'), resume: v('Resuming', 'Resumed', 'EXECUTING', 'has resumed'), continue: v('Continuing', 'Continued', 'EXECUTING', 'is open'), play: v('Starting', 'Started', 'EXECUTING', 'is playing'), open: v('Opening', 'Opened', 'EXECUTING', 'is open'), exit: v('Leaving', 'Left', 'EXECUTING', 'is off'), switch: v('Switching to', 'Switched to', 'EXECUTING', 'is open'), navigate: v('Opening', 'Opened', 'EXECUTING', 'is open'), activate: v('Switching on', 'Switched on', 'EXECUTING', 'is on'), enable: v('Switching on', 'Switched on', 'EXECUTING', 'is on'), cancel: v('Cancelling', 'Cancelled', 'EXECUTING', 'is cancelled'),
  extend: v('Extending', 'Extended', 'EXECUTING', 'was extended'), skip: v('Skipping', 'Skipped', 'EXECUTING', 'was skipped'), next: v('Moving to', 'Moved to', 'EXECUTING', 'is playing'), previous: v('Going back to', 'Went back to', 'EXECUTING', 'is playing'), shuffle: v('Shuffling', 'Shuffled', 'EXECUTING', 'was shuffled'), reorder: v('Reordering', 'Reordered', 'EXECUTING', 'was reordered'), repeat: v('Repeating', 'Repeated', 'EXECUTING', 'is set to repeat'), seek: v('Moving through', 'Moved through', 'EXECUTING'), block: v('Blocking', 'Blocked', 'EXECUTING', 'is blocked'), decline: v('Leaving out', 'Left out', 'EXECUTING'),
  favourite: v('Adding to your favourites:', 'Added to your favourites:', 'EXECUTING', 'is a favourite'), make: v('Playing', 'Played', 'EXECUTING', 'was played'), undo: v('Taking back', 'Took back', 'EXECUTING', 'was taken back'), resign: v('Resigning', 'Resigned', 'EXECUTING', 'is over'), submit: v('Checking', 'Checked', 'ANALYSING'), ask: v('Going through', 'Went through', 'ANALYSING'), post: v('Writing', 'Wrote', 'WRITING', 'is in the chat'), write: v('Sending changes to', 'Sent changes to', 'EXECUTING', 'was sent'), ai: v('Writing', 'Wrote', 'WRITING'),
}
/** Words in action names that people wouldn't say. */
const SAY: Record<string, string> = { workflow: 'automation', workflows: 'automations', track: 'song', tracks: 'songs', person: '', update: 'app update', api: 'API', youtube: 'YouTube', gmail: 'Gmail', google: 'Google', neuro: 'Neuro', quest: 'Quest', gemini: 'Gemini' }
/** The few objects a name says badly. */
const OBJECT: Record<string, string> = {
  downloadStreamingVideo: 'the video to this device', saveStreamingVideoToCloud: 'the video to your cloud', showDownloadedVideos: 'your downloaded videos', playDownloadedVideos: 'your downloaded videos', getStreamingStorage: 'the space that is left', deleteDownloadedCopy: 'the downloaded copy',
  uploadToCloud: 'your files to the cloud', getCloudUsage: 'your cloud storage', trashCloudFile: 'the cloud file',
  openDrivingMode: 'Driving Mode', exitDrivingMode: 'Driving Mode', getTripDistance: 'how far you’ve gone', setDrivingLook: 'the look of the dashboard', startNewJourney: 'a new journey', searchWeb: 'the web', browseWeb: 'the web', retrieveWebPage: 'the web page', compareSources: 'the sources', summarizeResearch: 'what I found', getResearchSources: 'the sources', searchApplication: 'your app', changeTheme: 'the theme', updateSettings: 'your settings', getCurrentPage: 'this page', getWeather: 'the weather', convertCurrency: 'the amount', searchMail: 'your inbox', readMailFrom: 'the latest mail', checkNewMail: 'your new mail', checkGmail: 'your Gmail inbox', getUpcomingTracks: 'what plays next', rememberFact: 'what you told me', forgetMemory: 'what you told me', getNowPlaying: 'what is playing', continueWatching: 'what you were watching', openStreaming: 'Streaming', setBudgetSelf: 'who you are in the budget', setWorkflowEnabled: 'your automation', findStreamingVideos: 'videos', aiAssist: 'an answer',
  nextTrack: 'the next song', previousTrack: 'the previous song', setMusicMood: 'the mood of your music', setMusicVolume: 'the volume', seekTrack: 'the song', shuffleQueue: 'your queue', reorderQueue: 'your queue', repeatQueue: 'your queue', pauseAllWorkflows: 'all your automations', deleteAllNotes: 'all your notes', makeChessMove: 'your move', explainLastChessMove: 'the last move', undoChessMove: 'the last move', requestChessHint: 'a good move', requestPuzzleHint: 'a hint', getChessLegalMoves: 'the possible moves', getChessPosition: 'the board', getCommunicationGuidance: 'how to say it', remindBeforeTaskDue: 'a reminder for the task', askToReschedule: 'the times that are free',
  addMissingTracks: 'the missing songs', declineMissingTracks: 'the missing songs', playSimilarTracks: 'similar songs', runAdhocWorkflow: 'your steps', postAssistantMessage: 'the message', getMonthlyPlays: 'what you played this month', showSoundtrack: 'the soundtrack', submitBrainAnswer: 'your answer', markTrackMood: 'the mood of the song', classifyMusicMood: 'your songs by mood', getApiUsageReport: 'your API usage', askFiles: 'your files', listChatFiles: 'the files in this chat', reviseDocument: 'your document', extendSleepTimer: 'the sleep timer', cancelSleepTimer: 'the sleep timer', startSleepTimer: 'the sleep timer', enableFetchThen: 'web search', enableMusicFetch: 'the song lookup', applyDayPlan: 'your day plan', setPlayerColor: 'your side', addYouTubeLink: 'the YouTube link', generateImagePaid: 'your image',
}
const VIA: Record<string, Via> = { searchWeb: 'web', browseWeb: 'web', retrieveWebPage: 'web', searchYouTubeVideos: 'web', getWeather: 'web', convertCurrency: 'web', checkGmail: 'service', checkNewMail: 'service', readMailFrom: 'service', searchMail: 'service', checkGoogleCalendar: 'service', readPlugin: 'service', writePlugin: 'service', generateImage: 'service', generateImagePaid: 'service' }
const PLUGIN: Record<string, string> = { gmail: 'Gmail', zoho: 'Zoho Mail', github: 'GitHub', todoist: 'Todoist' }
/** Details that may be shown: names and search words. Texts, answers and anything secret are never read. */
const SAFE = ['title', 'name', 'query', 'topic', 'goal', 'artist', 'movie', 'city', 'place', 'person', 'playlist', 'label', 'theme', 'mood', 'page'] as const
export const short = (s: string, n = 38) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }
function detail(params: unknown): string | undefined { const p = (params ?? {}) as Record<string, unknown>; for (const k of SAFE) { const x = p[k]; if (typeof x === 'string' && x.trim()) return short(x) } return undefined }

export interface Told { stage: Stage; via: Via; /** While it runs. */ now: string; /** Once it is done. */ done: string; /** While its result is confirmed. Empty when nothing sensible can be said. */ check: string }
const plain = (stage: Stage, now: string, done: string, check = '', via: Via = 'device'): Told => ({ stage, now, done, check, via })

/** Describes an action of the app from its name and safe details. Null when the name starts with no verb it knows. */
export function tell(name: string, params?: unknown): Told | null {
  const p = (params ?? {}) as Record<string, unknown>; const via = VIA[name] ?? 'device'
  if (name === 'readPlugin' || name === 'writePlugin') {
    const id = String(p.plugin ?? ''), who = PLUGIN[id] ?? 'the connected app'
    if (name === 'readPlugin') return /mail|zoho/i.test(id) ? plain('RETRIEVING', 'Retrieving your emails…', `Checked ${who}`, '', via) : plain('RETRIEVING', `Retrieving data from ${who}…`, `Checked ${who}`, '', via)
    return plain('EXECUTING', `Sending your changes to ${who}…`, `Sent your changes to ${who}`, `Checking that ${who} accepted the changes…`, via)
  }
  const words = name.replace(/YouTube/g, 'Youtube').match(/^[a-z]+|[A-Z]+(?![a-z])|[A-Z][a-z]*/g) ?? []; const verb = VERBS[words[0] ?? '']; if (!verb) return null
  const what = detail(p); const quoted = what ? ` “${what}”` : ''
  if (name === 'playMusic') return what ? plain('SEARCHING', `Finding “${what}” in your library…`, `Looked for “${what}” in your library`, `Checking that “${what}” is playing…`) : plain('SEARCHING', 'Choosing songs from your library…', 'Chose songs from your library', 'Checking that the music is playing…')
  if (name === 'navigateTo') { const to = String(p.page ?? p.path ?? '').replace(/^\//, '').replace(/[-/?].*$/, ''); return plain('EXECUTING', to ? `Opening ${to}…` : 'Opening the page…', to ? `Opened ${to}` : 'Opened the page', to ? `Checking that ${to} is open…` : 'Checking that the page is open…') }
  const say = (l: string[]) => l.map((w) => SAY[w.toLowerCase()] ?? w.toLowerCase()).filter(Boolean).join(' '); const own = (t: string) => `${/^(?:current|last|next|now|song|songs|video|soundtrack)\b/.test(t) ? 'the' : 'your'} ${t}`
  // "addSongToPlaylist" → "Adding the song to your playlist"
  const link = words.findIndex((w, i) => i > 0 && /^(?:To|From)$/.test(w))
  if (link > 0 && !OBJECT[name]) { const moved = say(words.slice(1, link)); const o = `${own(!moved || moved === 'current' ? `${moved} song`.trim() : moved)}${quoted}`, to = `${words[link].toLowerCase()} your ${say(words.slice(link + 1))}`; return { stage: verb.stage, via, now: `${verb.ing} ${o} ${to}…`, done: `${verb.past} ${o} ${to}`, check: words[link] === 'To' ? `Checking that ${o} ${/songs$/.test(o) ? 'are' : 'is'} in your ${say(words.slice(link + 1))}…` : `Checking that ${o} is out of your ${say(words.slice(link + 1))}…` } }
  let object = OBJECT[name] ?? own(say(words.slice(1)))
  if (object === 'your') object = 'that'
  // "Searching your notes for “rain”", "Creating your task “Buy milk”"
  const looks = verb.stage === 'SEARCHING' || name === 'getWeather' || name === 'readMailFrom'; const from = name === 'readMailFrom' && typeof p.from === 'string' ? ` from ${short(p.from)}` : ''
  const tail = from || (looks && what ? ` for “${what}”` : quoted && !/^the |^what |^how |^that$/.test(object) ? quoted : '')
  return { stage: verb.stage, via, now: `${verb.ing} ${object}${tail}…`, done: `${verb.past} ${object}${tail}`, check: verb.check ? `Checking that ${object}${tail && !looks ? tail : ''} ${/s$/.test(object) && !/ss$/.test(object) ? verb.check.replace(/^was /, 'were ').replace(/^is /, 'are ').replace(/^has /, 'have ') : verb.check}…` : `Checking the result…` }
}
/** How many things a result really holds. Undefined when it doesn't say. */
export function countIn(data: unknown): number | undefined {
  if (!data || typeof data !== 'object') return Array.isArray(data) ? (data as unknown[]).length : undefined
  const d = data as Record<string, unknown>; if (typeof d.count === 'number') return d.count
  const l = Object.values(d).filter(Array.isArray) as unknown[][]; return l.length === 1 ? l[0].length : undefined
}
/** What was done, with the count when the result gave one. */
export function outcome(t: Told, data?: unknown): string { const n = countIn(data); return n === undefined || !['SEARCHING', 'RETRIEVING', 'READING'].includes(t.stage) ? t.done : `${t.done}: ${n === 0 ? 'nothing found' : `${n} found`}` }
/** Said under the line when the same work goes on for a long time. Only what is known: where it is waiting, and for how long. */
export function delay(via: Via, seconds: number, online: boolean, writing = false): string {
  if (via !== 'device' && !online) return 'You’re offline, so this is waiting for your connection.'
  const t = seconds >= 60 ? `${Math.floor(seconds / 60)} min` : `${seconds} seconds`
  return via === 'provider' ? (writing ? `It is still arriving (${t}).` : `Still waiting for the answer (${t}).`) : via === 'web' ? `The website is slow to answer (${t}).` : via === 'service' ? `Waiting for the service to answer (${t}).` : `Still working on this device (${t}).`
}
/** Which movement of the orb goes with a stage. */
export const ORB = { UNDERSTANDING: 'analysing', PLANNING: 'planning', SEARCHING: 'searching', RETRIEVING: 'retrieving', READING: 'retrieving', ANALYSING: 'analysing', COMPARING: 'analysing', CALCULATING: 'analysing', WRITING: 'responding', CREATING: 'executing', EXECUTING: 'executing', VERIFYING: 'verifying', COMPLETED: 'responding', FAILED: 'error', WAITING_FOR_USER: 'idle' } as const satisfies Record<Stage, string>
