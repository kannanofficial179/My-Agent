export const config: { maxDuration: number }
export function parseRequest(b: Record<string, unknown>): { error: string; code?: string } & Record<string, any>
export default function handler(req: any, res: any, deps?: Record<string, any>): Promise<void>
