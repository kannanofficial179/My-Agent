/** What Bobo can see and do in a browser. Two backends offer this: real Chrome through the companion, and the in-app reader. */
export interface El {
  /** Reference for acting on it. Text and headings have none. Valid only for the snapshot it came from. */
  r?: string
  t: string            // text | heading | link | button | field | checkbox | radio | select | option | tab | menuitem | dialog-button
  n: string
  v?: string
  /** Where a link goes, when the browser says. */
  u?: string
  on?: boolean; sel?: boolean; off?: boolean
  /** On the page but scrolled out of view. */
  far?: boolean
  /** A password, code, card or ID field. Its contents are never sent here. */
  secret?: boolean
}
export interface Snapshot { snap: string; host: string; url: string; title: string; nodes: El[]; loading?: boolean; cut?: boolean; notice?: string; error?: string; /** Hobbay's own page: never read or operated. */ own?: boolean }

export type Cmd = 'open' | 'click' | 'type' | 'enter' | 'scroll' | 'nav' | 'tabs' | 'switchTab' | 'closeTab'

/** `code` is stable, `message` is safe to show. */
export class BrowserError extends Error { constructor(public code: string, message: string) { super(message); this.name = 'BrowserError' } }

export interface Backend {
  kind: 'chrome' | 'reader'
  begin(goal: string, signal: AbortSignal): Promise<void>
  end(summary: string): Promise<void>
  /** The line shown over Chrome. */
  say(text: string): void
  observe(signal: AbortSignal): Promise<Snapshot>
  act(cmd: Cmd, params: Record<string, unknown>, signal: AbortSignal): Promise<Record<string, unknown>>
  ask(text: string, signal: AbortSignal): Promise<boolean>
}
