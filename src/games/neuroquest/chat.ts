import { LEVELS, MODES, type Level, type Mode } from './types'

export type NeuroIntent =
  | { kind: 'start'; mode?: Mode; level?: Level; timed?: boolean; daily?: boolean }
  | { kind: 'progress' }
  | { kind: 'continue' }

/** "brain training progress" belongs to the older practice games (mental math and friends), so progress needs one of these words. */
const BRAIN_PROGRESS = /\b(?:brain (?:game|games|challenge|quest)|neuro ?quest)\b/
const BRAIN = /\b(?:brain (?:training|game|games|challenge|quest|workout|exercise)|neuro ?quest)\b/
const strip = (t: string) => t.toLowerCase().replace(/^\s*(?:hey |hi |ok |okay )?bobo[\s,:-]+/, '').replace(/[?!.]+$/g, '').replace(/\s+/g, ' ').trim()

export function parseLevel(t: string): Level | undefined {
  if (/\b(expert|hardest|extreme|insane)\b/.test(t)) return 'expert'
  if (/\b(hard|difficult|tough|challenging)\b/.test(t)) return 'hard'
  if (/\b(easy|simple|beginner|gentle)\b/.test(t)) return 'easy'
  if (/\b(normal|medium|moderate)\b/.test(t)) return 'normal'
  return undefined
}
const parseTimed = (t: string): boolean | undefined => (/\b(untimed|no timer|without (?:a )?timer|no time limit|relaxed)\b/.test(t) ? false : /\btimed\b/.test(t) ? true : undefined)
export function parseMode(t: string): Mode | undefined {
  if (/\b(?:play|start|give me|let'?s (?:do|play)|open|begin)\b.*\bmemory (?:game|matrix|training|challenge|puzzle)\b/.test(t) && !/\b(match|cards?|pairs?)\b/.test(t)) return 'memory'
  if (/\bmemory matrix\b/.test(t)) return 'memory'
  if (/\b(?:number )?logic (?:puzzle|game|challenge|question|problem)s?\b|\bnumber logic\b/.test(t)) return 'logic'
  if (/\bfocus hunter\b|\bfocus (?:game|challenge)\b/.test(t)) return 'focus'
  if (/\bpattern master\b|\bpattern (?:game|puzzle|challenge)\b/.test(t)) return 'pattern'
  if (/\bdual[- ]?task\b/.test(t)) return 'dual'
  return undefined
}

/** `hasSaved` lets "continue my last challenge" mean this game only when it has something to continue. */
export function parseNeuro(raw: string, hasSaved: boolean): NeuroIntent | null {
  const t = strip(raw)
  if (!t || t.length > 140) return null
  if (BRAIN_PROGRESS.test(t) && /\b(progress|stats|statistics|results?|scores?|how am i doing|how'?s my)\b/.test(t)) return { kind: 'progress' }
  if (/\b(continue|resume|pick up|carry on)\b/.test(t) && (BRAIN.test(t) || (hasSaved && /\b(my )?(last|previous|unfinished) (brain )?(challenge|quest|training|round)\b/.test(t)))) return { kind: 'continue' }
  const daily = /\b(today'?s|todays|daily)\b.*\b(brain (?:challenge|quest|game|training)|neuro ?quest|quest)\b|\bdaily brain\b|\bbrain (?:challenge|quest) (?:for )?today\b/.test(t)
  if (daily && /\b(start|begin|play|open|do|give|launch|take|let'?s)\b/.test(t)) return { kind: 'start', daily: true, timed: parseTimed(t) }
  const mode = parseMode(t)
  const wantsStart = /\b(start|begin|play|open|launch|give me|let'?s|i want|do|try|another|new|show me)\b/.test(t)
  if (mode && wantsStart) return { kind: 'start', mode, level: parseLevel(t), timed: parseTimed(t) }
  if (BRAIN.test(t) && wantsStart) return { kind: 'start', level: parseLevel(t), timed: parseTimed(t) }
  return null
}
export { MODES, LEVELS }
