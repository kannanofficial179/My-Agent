/** Helping with a form on a website. Hobbay may not type inside a site, so it prepares the answers beside it; the person puts them in and presses Submit. */
import type { FormField, PageForm } from './types'

const KIN: [RegExp, string][] = [[/\b(?:e-?mail|mail id)\b/i, 'email'], [/\b(?:phone|mobile|tel|telephone|contact ?(?:no|number)|whatsapp|cell)\b/i, 'phone'], [/\b(?:company|organi[sz]ation|business|firm)\b/i, 'company'], [/\b(?:message|comments?|enquiry|inquiry|details|description|query)\b/i, 'message'], [/\bcountry\b/i, 'country'], [/\b(?:city|town)\b/i, 'city'], [/\b(?:address|street)\b/i, 'address'], [/\b(?:subject|topic)\b/i, 'subject'], [/\bname\b/i, 'name']]
/** Never prepared, never asked for. */
export const SECRET = /pass(?:word|code|wd)|\botp\b|\bpin\b|cvv|cvc|card|iban|account ?(?:no|number)|security code|aadhaar|\bssn\b|token/i
export const kindOf = (f: Pick<FormField, 'label' | 'name' | 'type'>) => (f.type === 'email' ? 'email' : f.type === 'tel' ? 'phone' : KIN.find(([re]) => re.test(`${f.label} ${f.name.replace(/[_-]/g, ' ')}`))?.[1] ?? '')
/** Values said in a sentence: “name Kannan, email a@b.com and message I need a quote”. */
export function valuesIn(text: string, fields: FormField[]): Record<string, string> {
  const words = fields.map((f) => ({ f, w: [...new Set([f.label, f.name.replace(/[_-]/g, ' '), kindOf(f)].map((x) => x.toLowerCase().replace(/[*:]/g, '').trim()).filter((x) => x.length > 1))] })), any = [...new Set([...words.flatMap((x) => x.w), 'email', 'phone', 'mobile', 'name', 'company', 'message', 'country', 'city'])].sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const out: Record<string, string> = {}, said = new Map<string, string>()
  for (const m of text.matchAll(new RegExp(`(?:^|[\\s,;])(?:my |the )?(${any})\\s*(?:is|as|to|=|:|-)?\\s+?["“']?(.+?)["”']?(?=\\s*(?:[,;\\n]|\\band\\b)\\s*(?:my |the )?(?:${any})\\b|[;\\n]|$)`, 'gi'))) said.set(m[1].toLowerCase(), m[2].replace(/[,.\s]+$/, '').trim())
  for (const { f, w } of words) { const hit = w.map((x) => said.get(x)).find(Boolean) ?? (kindOf(f) === 'phone' ? said.get('mobile') ?? said.get('phone') : undefined); if (hit) out[f.name] = hit }
  const mail = /[\w.+-]+@[\w-]+\.[\w.-]*\w/.exec(text)?.[0], tel = /\+?\d[\d -]{7,14}\d/.exec(text)?.[0]
  for (const f of fields) { const k = kindOf(f); if (k === 'email' && mail) out[f.name] = mail; if (k === 'phone' && !out[f.name] && tel) out[f.name] = tel; if (f.options?.length && out[f.name]) out[f.name] = f.options.find((o) => o.toLowerCase() === out[f.name].toLowerCase()) ?? out[f.name] }
  return out
}
/** A form that only asks for a page (a search, a filter) has an address of its own, so it can really be opened filled in. */
export function filledUrl(form: PageForm, values: Record<string, string>): string | null {
  if (form.method !== 'get') return null
  try { const u = new URL(form.action); for (const [k, v] of Object.entries(form.hidden ?? {})) u.searchParams.set(k, v); for (const f of form.fields) if (values[f.name]) u.searchParams.set(f.name, values[f.name]); return u.href } catch { return null }
}
