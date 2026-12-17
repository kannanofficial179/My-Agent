export function verifyIdToken(token: unknown, o?: { now?: number; keys?: Record<string, unknown>; project?: string }): Promise<{ uid: string } | null>
export function bearer(req: unknown): string
export function projectId(): string
