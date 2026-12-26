export interface Companion { port: number; issue(origin: string): string; renew(): void; close(): Promise<void>; live: { do(m: Record<string, unknown>): Promise<unknown>; stop(): Promise<void> } }
export const PORT: number
export function startCompanion(o?: { port?: number; dir?: string; window?: boolean; hosts?: Record<string, string>; onCode?: (code: string) => void }): Promise<Companion>
