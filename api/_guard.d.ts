export function guard(req: unknown, res: unknown, name: string, variant?: string, now?: number): boolean
export function guardStats(): { recent: { at: number; kind: string; endpoint: string }[]; tracked: number }
export function resetGuard(): void
