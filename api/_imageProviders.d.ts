export interface ModelDef { id: string; provider: string; model: string; label: string; note: string; ratios: string[]; sizes: string[]; negative: boolean; paid: boolean; shared: boolean; maxImages: number; verified: boolean }
export const MODELS: ModelDef[]
export const PROVIDERS: { id: string; label: string; fields: { id: string; label: string; secret?: boolean }[]; help: string }[]
export const STYLES: { id: string; label: string; hint: string }[]
export const ALL_RATIOS: string[]
export class ProviderError extends Error { code: string; retriable: boolean }
export function modelById(id: string): ModelDef | undefined
export function dimensions(model: ModelDef, ratio: string, size: string): [number, number]
export function stylePrompt(prompt: string, style?: string): string
export function classify(status: number, text?: string, personal?: boolean): ProviderError
export function sniff(buf: Buffer): string | null
export function generateOne(model: ModelDef, p: { prompt: string; negative?: string; width: number; height: number; seed?: number }, creds: { accountId?: string; token: string }, o?: { personal?: boolean; timeoutMs?: number; fetchFn?: typeof fetch }): Promise<{ mime: string; base64: string }>
export function testConnection(provider: string, creds: { accountId?: string; token: string }, fetchFn?: typeof fetch): Promise<string>
