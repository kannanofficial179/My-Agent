/** Which actions need the person's yes, and what they are told first. Pure. When in doubt, it asks. */
import { hostOf } from '../url'
import type { El, Look } from './types'

export type Risk = 'purchase' | 'reservation' | 'message' | 'publish' | 'account' | 'delete' | 'form' | 'signin' | 'other'
const SAYS: Record<Risk, string> = {
  purchase: 'This looks like a purchase or payment.', reservation: 'This looks like a booking or reservation.', message: 'This sends something to other people.', publish: 'This publishes something others can see.',
  account: 'This changes an account or gives a permission.', delete: 'This removes or cancels something.', form: 'This sends the form to the website.', signin: 'This signs you in with what you typed.', other: 'Bobo is not sure what this does.',
}
const RISKS: [Risk, RegExp][] = [
  ['purchase', /\b(?:buy|purchase|pay|payment|place (?:your |my |the |an )?order|order (?:now|and pay)|complete (?:the |your |my )?(?:order|purchase)|confirm (?:the |your |my |and )?(?:order|purchase|pay\w*)|subscribe|start (?:my |your )?(?:free )?trial|upgrade|donate|(?:place|submit) bid|top ?up|recharge|kaufen|bestellen|comprar|acheter|payer)\b|வாங்கு|செலுத்து|खरीद|भुगतान/i],
  ['reservation', /\b(?:reserve|book (?:now|it|this|a|an|your|my|the|room|table|tickets?|appointment|hotel|flight|seats?)|(?:confirm|complete) (?:the |your |my )?(?:booking|reservation|appointment)|schedule (?:an? |the |my )?(?:appointment|visit|call|meeting)|reservar|réserver|buchen)\b|^book$|முன்பதிவு|बुक/i],
  ['delete', /\b(?:delete|erase|remove (?:account|permanently|all|everything)|cancel (?:my |the |your |this )?(?:order|booking|subscription|membership|reservation|plan|ticket|account)|unsubscribe|close (?:my |your )?account|deactivate|withdraw|transfer|refund|empty (?:trash|bin)|löschen|eliminar|supprimer)\b|நீக்கு|हटाएं/i],
  ['publish', /\b(?:publish|tweet|go live|upload)\b|^post(?: (?:now|comment|review|reply|it|ad|job|answer|question))?$/i],
  ['message', /^(?:send|reply|submit|invite|share|forward|e-?mail (?:it|them|this)|comment|apply(?: now)?|enviar|envoyer|senden|absenden)\b|அனுப்பு|சமர்ப்பி|भेजें/i],
  ['account', /\b(?:save (?:changes|settings|preferences|profile|address|card)|update (?:my |your )?(?:profile|account|password|settings|address|payment|card)|change (?:my |your )?(?:password|e-?mail|plan|phone|address)|create (?:an? |my |your )?account|sign ?up|register|log ?out|sign ?out|authori[sz]e|allow|grant|i agree|agree|accept|connect (?:account|wallet))\b/i],
]
const COOKIE = /\bcookies?\b|\b(?:necessary|essential)\b/i
const PERSONAL_FIELD = /^(?:email|tel|textarea|secret|file|date)$/, SEARCH = /search|find|look ?up|^go$|filter|sort|தேடு/i

/** What pressing this would do, or null when nothing leaves the person's hands. `enter`: the key was pressed in this field. */
export function riskOf(el: El, page: Look, enter = false): Risk | null {
  const form = el.form !== undefined ? page.forms[el.form] : undefined, name = el.name.trim(), sends = !!form && (el.submit || enter)
  if (sends && form.fields.some((f) => f.type === 'secret')) return form.fields.some((f) => f.type === 'secret' && /card|cvv|cvc|iban|account/i.test(f.label)) ? 'purchase' : 'signin'
  if (form?.search && sends) return null
  const words = name.split(/\s+/).length, link = el.role === 'link' && !!el.href
  // a link to an article called “How to delete…” is reading, not deleting
  if (!enter && !(link && words > 4) && !(COOKIE.test(name) || /^(?:accept|agree|i agree|allow)(?: all)?$/i.test(name) && page.blocks.some((x) => COOKIE.test(x.text) && x.text.length < 700))) for (const [r, re] of RISKS) if (re.test(name) && !(link && (r === 'message' || r === 'publish' || r === 'account' && !/log ?out|sign ?out/i.test(name)))) return r
  if (sends && (form.method === 'post' || form.fields.some((f) => PERSONAL_FIELD.test(f.type)))) return SEARCH.test(name) && form.method === 'get' ? null : 'form'
  if (!name && el.role === 'button' && !sends && page.elements.some((x) => x.value && x.role === 'textbox')) return 'other'
  return null
}
const MONEY = /(?:₹|Rs\.?|INR|\$|€|£|USD|EUR|GBP)\s?\d[\d,.]*|\d[\d,.]*\s?(?:₹|rupees|dollars|euros|USD|EUR|INR)/i
/** The amounts the page itself shows next to words about paying. */
export function charges(page: Look): string[] {
  const near = page.blocks.map((x) => x.text).filter((t) => t.length < 220 && MONEY.test(t)), strong = near.filter((t) => /total|amount|due|pay|charge|fee|deposit/i.test(t)); return [...new Set(strong.length ? strong : near)].slice(0, 3)
}
const hidden = (e: El) => (e.secret ? (e.filled ? 'filled in by you' : 'empty') : e.role === 'checkbox' || e.role === 'radio' ? (e.checked ? 'yes' : '') : e.value ?? '')
/** What would be sent, as the page has it now. */
export const sending = (el: El, page: Look) => page.elements.filter((e) => (el.form !== undefined ? e.form === el.form : e.form === undefined && !/search/i.test(`${e.role} ${e.name}`)) && /^(?:textbox|combobox|select|checkbox|radio|file)$/.test(e.role) && hidden(e)).map((e) => ({ label: e.name || e.type || 'Field', value: hidden(e) }))
export function askFor(risk: Risk, el: El, page: Look, again: boolean): string {
  const s = sending(el, page), money = risk === 'purchase' || risk === 'reservation' ? charges(page) : []
  return [`${again ? 'Bobo already did this once in this task. Do it AGAIN: press' : 'Press'} “${el.name || 'the button without a name'}” on ${hostOf(page.url)}?`, SAYS[risk], `Page: ${page.title.slice(0, 90)}`,
    s.length ? `It sends:\n${s.slice(0, 14).map((x) => `• ${x.label}: ${x.value.slice(0, 120)}`).join('\n')}` : '', money.length ? `Cost shown on the page:\n${money.map((x) => `• ${x}`).join('\n')}` : risk === 'purchase' || risk === 'reservation' ? 'No cost is shown on this page.' : '', 'It may not be possible to undo this.'].filter(Boolean).join('\n')
}
/** A short mark of one exact sending, so the same one is noticed. It cannot be turned back into what was typed. */
export function markOf(el: El, page: Look): string { let a = 0xdeadbeef, b = 0x41c6ce57; for (const c of `${hostOf(page.url)}|${el.name}|${sending(el, page).map((x) => `${x.label}=${x.value}`).join('|')}`) { const n = c.codePointAt(0)!; a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677) } return ((a >>> 0).toString(36) + (b >>> 0).toString(36)).slice(0, 12) }
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/, PHONE = /(?:\+?\d[\s-]?){9,}/
/** Text that tells a website who the person is. */
export const isPersonal = (text: string, about: string) => EMAIL.test(text) || PHONE.test(text) || text.trim().length > 3 && about.toLowerCase().split('; ').some((m) => m.slice(m.indexOf(':') + 1).trim() === text.trim().toLowerCase())
/** The request as it is stored: what was wanted, not who wanted it. */
export const masked = (s: string) => s.replace(new RegExp(EMAIL, 'g'), '(email)').replace(/(?:\+?\d[\s-]?){9,}/g, '(number)').replace(/["“][^"”]{1,200}["”]/g, '“…”').slice(0, 300)
