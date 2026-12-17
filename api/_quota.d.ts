export interface Status { limit: number; used: number; reserved: number; remaining: number; date: string; resetAt: number }
export interface Store { kind: string; txn(path: string, fn: (d: any) => { doc: any; result: any }): Promise<{ result: any }> }
export const RESERVATION_MS: number
export function dailyLimit(): number
export function istDate(now?: number): string
export function resetAt(now?: number): number
export function quotaStatus(store: Store, uid: string, now?: number): Promise<Status>
export function reserve(store: Store, uid: string, idem: string, n: number, now?: number): Promise<{ ok: boolean; code?: string; charged?: number; status: Status }>
export function finish(store: Store, uid: string, idem: string, generated: number, now?: number): Promise<{ ok: boolean; charged: number; status?: Status }>
export function memoryStore(): Store
export function firestoreStore(account: { client_email: string; private_key: string }, project: string, fetchFn?: typeof fetch): Store
export const firestoreCodec: { toFs(v: unknown): any; fromFs(v: any): any }
export function chooseStore(env?: Record<string, string | undefined>): Store | null
