/**
 * Web NFC, used honestly. Chrome on Android can read and write NFC *tags* (stickers, cards). Browsers cannot make two phones
 * exchange data by touching, so nothing here claims that. A tag carries only a pairing link: a random session id, a device name and
 * connection details that expire in minutes. No account, no content.
 */
interface NDEFRecordInit { recordType: string; data: string }
interface NDEFReaderLike { write(m: { records: NDEFRecordInit[] }, o?: { signal?: AbortSignal }): Promise<void>; scan(o?: { signal?: AbortSignal }): Promise<void>; addEventListener(t: string, cb: (e: unknown) => void): void }
declare global { interface Window { NDEFReader?: new () => NDEFReaderLike } }

export type NfcSupport = { ok: true } | { ok: false; reason: 'insecure' | 'unsupported'; message: string }
export function nfcSupport(): NfcSupport {
  if (typeof window === 'undefined' || !('NDEFReader' in window)) return { ok: false, reason: 'unsupported', message: 'This browser can’t use NFC. Use the QR code instead.' }
  if (!window.isSecureContext) return { ok: false, reason: 'insecure', message: 'NFC needs a secure (https) page. Use the QR code instead.' }
  return { ok: true }
}
const explain = (e: unknown) => {
  const n = (e as { name?: string })?.name
  return n === 'NotAllowedError' ? 'NFC permission was denied. You can allow it in the browser’s site settings, or use the QR code.'
    : n === 'NotSupportedError' ? 'NFC is switched off or unavailable on this phone. Turn it on in system settings, or use the QR code.'
    : n === 'AbortError' ? 'NFC was cancelled.' : n === 'NetworkError' ? 'The tag couldn’t be written. It may be too small for this code, or removed too early. Use the QR code instead.'
    : 'NFC didn’t work. Use the QR code instead.'
}
export class NfcError extends Error {}
/** Writes the pairing link on a tag the person holds to the phone. Permission is requested only now, because they pressed the button. */
export async function writeTag(url: string, o: { signal?: AbortSignal } = {}): Promise<void> {
  const s = nfcSupport(); if (!s.ok) throw new NfcError(s.message)
  try { await new window.NDEFReader!().write({ records: [{ recordType: 'url', data: url }] }, o) } catch (e) { throw new NfcError(explain(e)) }
}
/** Waits for a tag carrying a Hobbay link. Calls `onLink` with the link, never with anything else the tag holds. */
export async function readTag(onLink: (url: string) => void, o: { signal?: AbortSignal; onError?: (m: string) => void } = {}): Promise<void> {
  const s = nfcSupport(); if (!s.ok) throw new NfcError(s.message)
  const r = new window.NDEFReader!()
  r.addEventListener('reading', (e) => {
    const rec = (e as { message?: { records?: { recordType: string; data?: DataView }[] } }).message?.records ?? []
    for (const x of rec) if (x.recordType === 'url' && x.data) { const url = new TextDecoder().decode(x.data); if (/#\/share\/join\?[cr]=/.test(url)) return onLink(url) }
    o.onError?.('That tag doesn’t hold a Hobbay pairing link.')
  })
  r.addEventListener('readingerror', () => o.onError?.('The tag couldn’t be read. Try again.'))
  try { await r.scan(o) } catch (e) { throw new NfcError(explain(e)) }
}
