/** The videos the assistant listed last (saved ids or fresh search results), so "play the second one" means something. */
import type { Result } from './search'

let items: (string | Result)[] = []
export const setListed = (next: (string | Result)[]) => { items = next }
export const listedAt = (n: number) => items[n - 1]
export const hasList = () => items.length > 0
