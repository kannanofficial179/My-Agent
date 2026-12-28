import type { ComponentType } from 'react'
import type { FilmAsk } from '@/films/ask'

/** The website itself in a frame, or its text laid out by Hobbay. */
export type View = 'page' | 'read'
export interface Entry { kind: 'home' | 'search' | 'page'; url: string; title: string }
/**
 * idle: not loaded (a restored or resting tab) · checking: asking whether the site allows being shown here · loading · ready ·
 * blocked: the site does not allow it · slow: no answer from the frame yet · stopped · error.
 */
export type TabState = 'idle' | 'checking' | 'loading' | 'ready' | 'blocked' | 'slow' | 'stopped' | 'error'
export interface Tab {
  id: string; entries: Entry[]; at: number; view: View; state: TabState
  /** What the site's own headers say. `unknown` is shown to the person as exactly that. */ frame: 'allowed' | 'denied' | 'unknown'
  /** A link was followed inside the frame. Its address is hidden from Hobbay by browser security. */ moved: boolean
  /** Changes on every load, so a frame is replaced rather than re-pointed. */ load: number
  /** The section Bobo moved the real page to. */ anchor?: { url: string; id: string; at: number; n: number }
  /** The frame is made this tall, so it can be scrolled from outside. */ long?: number
  /** Laid out this wide and shrunk to the screen, for sites that would be cut off. 0 is full size; unset lets Hobbay decide. */ fit?: number
  message?: string
}
export interface Hit { title: string; url: string; snippet: string }
export interface FormField { name: string; label: string; type: string; required?: boolean; options?: string[] }
export interface PageForm { method: 'get' | 'post'; action: string; fields: FormField[]; hidden?: Record<string, string> }
export interface PageContent { url: string; /** What the link to it was called. */ name?: string; forms?: PageForm[]; title: string; description?: string; blocks: { h?: number; text: string; /** Where the section starts in the real page. */ id?: string; /** Its number in a numbered list. */ n?: number }[]; links: { text: string; url: string }[]; contacts: string[] }

export interface Saved { kind: 'history' | 'bookmark' | 'reading'; id: string; owner?: string; url: string; title: string; at: number }
export interface SavedTabs { kind: 'tabs'; id: string; owner?: string; tabs: { /** Kept so a page open in the live browser is found again. */ id?: string; entries: Entry[]; at: number; view: View }[]; active: number; at: number }
export type BrowserRow = Saved | SavedTabs | TaskRow

/** 'list' is Hobbay's own short list, which Bobo can read. */
export type SearchId = 'bing' | 'google' | 'list' | 'duckduckgo'
export interface Prefs {
  search: SearchId; homepage: string; startup: 'home' | 'restore' | 'homepage'
  history: boolean; /** Ask Hobbay's server whether a site allows embedding before showing it. */ precheck: boolean
  /** Throw away cookies and site data when the tab closes. Only where the browser offers it. */ temporary: boolean
  downloads: boolean; popups: boolean
  saver: 'save' | 'balanced' | 'more'
  analysis: 'off' | 'ask' | 'allow'; learn: boolean
}

// ---------- the engine behind the browser. A future runtime implements this and nothing above it changes.
export interface Verdict { frame: Tab['frame']; url: string; title?: string }
export interface Caps { /** Bobo may scroll it. */ scroll: boolean; /** Bobo may follow its links. */ links: boolean; /** Its text can be obtained. */ read: boolean; /** Buttons and forms can be operated. */ operate: boolean }
export interface SurfaceProps { tab: Tab; url: string; hidden: boolean; prefs: Prefs; onLoad(): void }
export interface BrowserProvider {
  id: string; name: string
  /** What is possible right now, for this kind of page in this view. Bobo offers nothing beyond it. */
  caps(entry: Entry, view: View): Caps
  check(url: string, signal: AbortSignal): Promise<Verdict>
  read(url: string, signal: AbortSignal): Promise<PageContent>
  search(q: string, signal: AbortSignal): Promise<Hit[]>
  /** A real browser: its pages can be seen and used, not only framed. */ live?: true
  /** Opens the page itself. Without it, the surface does. `keep`: a page already open there is left as it is. */
  load?(tab: string, url: string, how: 'keep' | 'fresh' | 'back' | 'forward', signal: AbortSignal): Promise<{ url: string; title: string }>
  /** The person closed the tab, or moved to it. */ closed?(tab: string): void; section?(tab: string, id: string): void
  /** Loaded only when a page is first shown. */
  surface(): Promise<{ default: ComponentType<SurfaceProps> }>
}
// ---------- one task Bobo did or is doing in the live browser. Kept on this device so it survives a refresh; typed values are never in it.
export type TaskState = 'CREATED' | 'UNDERSTANDING' | 'PLANNING' | 'READY' | 'RUNNING' | 'WAITING_FOR_USER' | 'PAUSED' | 'RECOVERING' | 'VERIFYING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'
export interface TaskItem { title: string; url: string; facts: Record<string, string> }
export interface TaskRow {
  kind: 'task'; id: string; owner?: string; at: number; updated: number; state: TaskState
  /** The request, without e-mail addresses, numbers or quoted text. */ goal: string
  plan: string[]; now?: string; steps: { label: string; ok: boolean; note?: string; at: number }[]
  /** Pages really opened, and which of them were read. */ pages: { url: string; title: string; read: boolean }[]
  items: TaskItem[]; notes: { text: string; url: string }[]
  approvals: { what: string; host: string; ok: boolean; at: number }[]; /** Marks of what was already sent, so nothing is sent twice. */ sent: string[]
  /** A film being looked for, so the search can be taken up again. */ film?: FilmAsk
  answer?: string; question?: string; error?: string; /** The page's own words the outcome rests on. */ evidence?: string
}
/** `code` is stable, `message` is safe to show. */
export class BrowserError extends Error { constructor(public code: string, message: string) { super(message); this.name = 'BrowserError' } }
