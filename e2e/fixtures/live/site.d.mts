export interface Sites { log: string[]; state: { broken: boolean; slow: number }; hosts: Record<string, string>; close(): Promise<void> }
export function startSites(): Promise<Sites>
export function slug(s: string): string
