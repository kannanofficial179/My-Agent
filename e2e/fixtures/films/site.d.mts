export function startFilmSites(root?: string): Promise<{ log: string[]; state: { cutAt: number; wall: boolean; slow: number }; clip: Buffer; hosts: Record<string, string>; close(): Promise<void> }>
