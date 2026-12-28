/** What can be locked, and which pages, Bobo actions and notices belong to each. Pure. */
export const MODULES = [
  { id: 'notes', label: 'Notes', hint: 'Your notes', path: '/notes' },
  { id: 'tasks', label: 'Tasks', hint: 'Tasks and reminders', path: '/tasks' },
  { id: 'calendar', label: 'Calendar', hint: 'Events and schedule', path: '/calendar' },
  { id: 'progress', label: 'Progress', hint: 'Every Progress tab and achievements', path: '/progress' },
  { id: 'people', label: 'People', hint: 'The People tab in Progress', path: '/progress?tab=people' },
  { id: 'rules', label: 'Rules', hint: 'The Rules tab in Progress', path: '/progress?tab=rules' },
  { id: 'routines', label: 'Daily Routines', hint: 'The routines tab on Home', path: '/?tab=routines' },
  { id: 'automations', label: 'Automations', hint: 'Automations and their history', path: '/workflows' },
  { id: 'music', label: 'Music', hint: 'Your library and playlists', path: '/music' },
  { id: 'streaming', label: 'Streaming', hint: 'Videos and watch history', path: '/streaming' },
  { id: 'browser', label: 'Browser', hint: 'Tabs, bookmarks and browsing history', path: '/browser' },
  { id: 'cloud', label: 'Cloud', hint: 'Your photos, videos and files', path: '/cloud' },
  { id: 'nutrition', label: 'Nutrition & Wellness', hint: 'Food diary, body and health details', path: '/nutrition' },
  { id: 'games', label: 'Games & chess', hint: 'Games, puzzles and chess history', path: '/hub' },
  { id: 'profile', label: 'Profile', hint: 'Your profile page', path: '/profile' },
] as const

export type ModuleId = (typeof MODULES)[number]['id']
/** `privacy` is not a page anyone switches on: it guards the lock settings and data export once a PIN exists. */
export type LockId = ModuleId | 'privacy'
export const moduleLabel = (id: LockId) => (id === 'privacy' ? 'Privacy settings' : MODULES.find((m) => m.id === id)!.label)

const GAME_PAGES = /^\/(hub|training|g|play|versus|puzzles|openings|learn|coach|games|analysis|brain|leaderboard)(\/|$)/

/** Which locks a link falls under, for things that point at a page without opening it (notices). */
export function modulesForLink(to: string): ModuleId[] {
  const [rawPath, query = ''] = to.replace(/^#/, '').split('?')
  const path = rawPath.toLowerCase().replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')
  const tab = new URLSearchParams(query).get('tab')
  const under = (p: string) => path === p || path.startsWith(`${p}/`)
  if (under('/notes')) return ['notes']
  if (under('/tasks')) return ['tasks']
  if (under('/calendar')) return ['calendar']
  if (under('/progress')) return tab === 'people' || tab === 'rules' ? ['progress', tab] : tab === 'plan' ? ['progress', 'rules', 'routines'] : ['progress']
  if (under('/achievements')) return ['progress']
  if (path === '/' && tab === 'routines') return ['routines']
  if (under('/workflows') || under('/automations')) return ['automations']
  if (under('/music')) return ['music']
  if (under('/streaming')) return ['streaming']
  if (under('/browser')) return ['browser']
  if (under('/cloud')) return ['cloud']
  if (under('/nutrition')) return ['nutrition']
  if (under('/profile')) return ['profile']
  return GAME_PAGES.test(path) ? ['games'] : []
}

export function noticeModules(n: { to?: string; focus?: string }): ModuleId[] {
  if (n.focus === 'reminders') return ['tasks']
  if (n.focus === 'quick-notes') return ['notes']
  return n.to ? modulesForLink(n.to) : []
}

const ACTIONS: Record<string, ModuleId[]> = {}
const own = (ids: ModuleId[], ...names: string[]) => names.forEach((n) => { ACTIONS[n] = ids })
own(['notes'], 'createNote', 'updateNote', 'deleteNote', 'deleteAllNotes', 'searchNotes')
own(['notes'], 'repeatBudgetExpense', 'updateBudgetExpense', 'deleteBudgetExpense', 'moveBudgetExpense', 'addMoneyEntry', 'setSpendingLimit', 'getMoneySummary', 'createBudget', 'setBudgetSelf', 'addBudgetParticipant', 'addBudgetCategory', 'recordBudgetPayment', 'addBudgetExpense', 'addBudgetExpenseItems', 'recordBudgetSettlement', 'getBudgetStatus')
own(['tasks'], 'createTask', 'updateTask', 'completeTask', 'deleteTask', 'searchTasks', 'createReminder', 'listReminders', 'snoozeReminder', 'remindBeforeTaskDue', 'applyDayPlan', 'summarizeCompletedTasks')
own(['calendar'], 'createCalendarEvent', 'checkGoogleCalendar')
own(['notes', 'tasks', 'calendar'], 'searchApplication', 'showDailySummary')
own(['progress'], 'getDailyProgress', 'getWeeklyProgress', 'showWeeklyReport', 'reviewPersonalProgress', 'createLifePlan', 'getLifePlan', 'updateLifePlan')
own(['browser'], 'browseWeb')
own(['streaming'], 'downloadStreamingVideo', 'showDownloadedVideos', 'playDownloadedVideos', 'getStreamingStorage', 'deleteDownloadedCopy')
own(['streaming', 'cloud'], 'saveStreamingVideoToCloud')
own(['cloud'], 'findCloudFiles', 'openCloudFile', 'getCloudUsage', 'uploadToCloud', 'trashCloudFile')
own(['nutrition'], 'logFood', 'logDrink', 'logWater', 'analyseFoodPhoto', 'updateFoodLog', 'deleteFoodLog', 'getTodayNutrition', 'getTodayFoodTimeline', 'getMealHistory', 'getHydrationSummary', 'getDailyWellnessSummary', 'getWeeklyNutritionReport', 'getPersonalizedFoodSuggestions', 'getDailyMotivation', 'getWellnessGoals', 'updateWellnessGoals', 'getNutritionProfile', 'updateNutritionProfile', 'calculateNutritionTargets', 'generateMealPlan', 'replacePlannedMeal', 'saveMealPlan', 'logBodyMeasurement', 'getBodyProgress',
  'logMeal', 'updateMeal', 'deleteMeal', 'analyseFoodImage', 'getDailyNutrition', 'getWeeklyNutrition', 'addWaterIntake', 'getHydrationProgress', 'getNutritionRecommendations')
own(['rules'], 'createRule', 'updateRule', 'deleteRule', 'getRules', 'getRuleHistory', 'completeRule', 'pauseRule')
own(['routines'], 'createRoutine', 'updateRoutine', 'deleteRoutine', 'completeRoutine', 'skipRoutine', 'rescheduleRoutine', 'getDailyRoutines', 'getRoutineHistory', 'askToReschedule')
own(['people'], 'createPersonProfile', 'updatePersonProfile', 'deletePersonProfile', 'getPersonProfiles', 'getCommunicationGuidance')
own(['automations'], 'createWorkflow', 'saveWorkflowDraft', 'updateWorkflow', 'deleteWorkflow', 'activateWorkflow', 'setWorkflowEnabled', 'runWorkflow', 'retryWorkflow', 'cancelWorkflow', 'listWorkflows', 'getWorkflowStatus', 'pauseAllWorkflows')
// playback controls stay free; only what reveals the library or history is held back
own(['music'], 'searchMusic', 'searchMusicLibrary', 'getListeningHistory', 'getMonthlyPlays', 'getUpcomingTracks')

export const modulesForAction = (name: string): ModuleId[] => ACTIONS[name] ?? []

/** A safety net for questions Bobo answers without an action. Asking to *open* a page is fine: the page itself is locked. */
const WORDS: [ModuleId, RegExp][] = [
  ['notes', /\bnotes?\b/], ['tasks', /\b(tasks?|to-?dos?|reminders?)\b/], ['calendar', /\b(calendar|events?|agenda|schedule|meetings?)\b/], ['progress', /\bprogress\b/],
  ['people', /\b(people|person profiles?)\b/], ['rules', /\brules?\b/], ['routines', /\broutines?\b/], ['automations', /\b(automations?|workflows?)\b/],
]
export function modulesForMessage(text: string): ModuleId[] {
  const t = text.toLowerCase().trim()
  if (/^(please )?(open|go to|navigate to|take me to)\b/.test(t)) return []
  return WORDS.filter(([, re]) => re.test(t)).map(([id]) => id)
}
