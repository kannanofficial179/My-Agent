/** What Bobo can show with an answer. All of it is saved with the message, so it is still there after a refresh. */
export type Origin = 'screenshot' | 'reference' | 'schematic'
/** Said under every picture. A drawing is never passed off as a real screen. */
export const ORIGIN: Record<Origin, string> = { screenshot: 'Real screenshot', reference: 'Picture from the web', schematic: 'Drawn by Bobo, not a screenshot' }
export interface Source { url: string; publisher: string; title?: string; license?: string; author?: string; at: number }
export interface Picture { url: string; alt: string; origin: Origin; source?: Source; w?: number; h?: number; /** A real place in a real screenshot, in percent. */ mark?: { x: number; y: number; w: number; h: number; label: string } }
export interface Control { label: string; kind: 'menu' | 'button' | 'field' | 'toggle' | 'item' | 'text'; value?: string }
export interface Screen { app: string; /** Where in the program, from the outside in. */ path: string[]; controls: Control[]; /** Which control to use. */ target: number }
export interface Step { title: string; text: string; expect?: string; warn?: string; screen?: Screen; picture?: Picture }
export interface Node { id: string; label: string; shape?: 'box' | 'round' | 'decision' | 'store' | 'cloud' | 'person'; fields?: string[] }
export interface Diagram { type: 'flow' | 'network' | 'er' | 'sequence' | 'tree' | 'plot'; direction?: 'down' | 'right'; nodes: Node[]; edges: { from: string; to: string; label?: string }[]; /** For plots: formulas in x. */ curves?: { expr: string; label?: string }[]; range?: [number, number] }
/** official: taken from the named page. ai: written by the AI provider and not checked against a page. */
export type Basis = 'official' | 'ai'
interface Base { title: string; query: string; basis: Basis; sources: Source[] }
export type Visual =
  | Base & { kind: 'guide'; platform?: string; steps: Step[]; at: number }
  | Base & { kind: 'diagram'; diagram: Diagram }
  | Base & { kind: 'compare'; sides: { name: string; about?: string; picture?: Picture }[]; rows: { what: string; values: string[] }[] }
  | Base & { kind: 'images'; pictures: Picture[] }
/** A capital at the start, but “iPhone” and “y = x” stay as they are. */
export const cap = (s: string) => (/^\p{Ll}[\p{Ll}\s]/u.test(s) && !s.includes('=') ? s[0].toUpperCase() + s.slice(1) : s)
