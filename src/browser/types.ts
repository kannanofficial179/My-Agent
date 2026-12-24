import type { ComponentType } from 'react'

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
export interface PageContent { url: string; /** What the link to it was called. */ name?: string; forms?: PageForm[]; title: string; description?: string; blocks: { h?: number; text: string; /** Where the section starts in the real page. */ id?: string }[]; links: { text: string; url: string }[]; contacts: string[] }

export interface Saved { kind: 'history' | 'bookmark' | 'reading'; id: string; owner?: string; url: string; title: string; at: number }
export interface SavedTabs { kind: 'tabs'; id: string; owner?: string; tabs: { entries: Entry[]; at: number; view: View }[]; active: number; at: number }
export type BrowserRow = Saved | SavedTabs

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
  /** Loaded only when a page is first shown. */
  surface(): Promise<{ default: ComponentType<SurfaceProps> }>
}
/** `code` is stable, `message` is safe to show. */
export class BrowserError extends Error { constructor(public code: string, message: string) { super(message); this.name = 'BrowserError' } }
