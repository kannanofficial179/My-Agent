/**
 * Optional voice. The microphone is only used after the user taps the mic button, stops when they tap again,
 * and nothing records in the background. Speech recognition is done by the BROWSER'S service (Chrome and Safari
 * may send audio to their vendor) — the UI says so. Spoken replies use the device's own speech synthesis.
 */
interface RecogEvent { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>; resultIndex: number }
interface Recog { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: RecogEvent) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null }
type RecogCtor = new () => Recog

const ctor = (): RecogCtor | null => { const w = window as unknown as { SpeechRecognition?: RecogCtor; webkitSpeechRecognition?: RecogCtor }; return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null }
export const sttSupported = () => typeof window !== 'undefined' && !!ctor()
export const ttsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window

let active: Recog | null = null
/** Lets the wake-word listener release the microphone while this recogniser is using it (phones allow only one). */
let micWatcher: ((busy: boolean) => void) | null = null
export const watchMic = (fn: typeof micWatcher) => { micWatcher = fn }
export const isListening = () => !!active

export function startListening(o: { lang: string; onText: (t: string, final: boolean) => void; onEnd: () => void; onError: (m: string) => void }): boolean {
  const C = ctor(); if (!C) { o.onError('Voice input is not supported in this browser.'); return false }
  stopListening()
  const r = new C(); r.lang = o.lang; r.interimResults = true; r.continuous = false
  r.onresult = (e) => { let text = ''; let final = false; for (let i = e.resultIndex; i < e.results.length; i++) { text += e.results[i][0].transcript; if (e.results[i].isFinal) final = true } o.onText(text.trim(), final) }
  r.onerror = (e) => o.onError(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Microphone permission was denied. You can allow it in your browser’s site settings.' : e.error === 'no-speech' ? 'I didn’t hear anything.' : e.error === 'network' ? 'Voice input needs a connection in this browser (it uses the browser’s speech service).' : `Voice input stopped (${e.error}).`)
  r.onend = () => { if (active === r) active = null; if (!active) micWatcher?.(false); o.onEnd() }
  active = r
  micWatcher?.(true)
  try { r.start(); return true } catch { active = null; micWatcher?.(false); o.onError('Could not start the microphone.'); return false }
}
export function stopListening() { try { active?.stop() } catch { /* */ } active = null }

type SpeechEvent = 'start' | 'word' | 'end'
const speechListeners = new Set<(e: SpeechEvent) => void>()
/** What the speech engine reports while a reply is read aloud. Some voices report no words, only start and end. */
export function onSpeech(fn: (e: SpeechEvent) => void) { speechListeners.add(fn); return () => { speechListeners.delete(fn) } }
const tell = (e: SpeechEvent) => speechListeners.forEach((fn) => fn(e))

/** Speak a reply. `onDone` fires when speech ends (or immediately if speech isn't available) — used to listen again for the answer. */
export function speak(text: string, lang: string, onDone?: () => void) {
  if (!ttsSupported()) { onDone?.(); return }
  try {
    window.speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text.replace(/[•*_`]/g, '').slice(0, 400)); u.lang = lang
    let fired = false; const fin = () => { if (!fired) { fired = true; onDone?.() } }
    u.onstart = () => tell('start'); u.onboundary = () => tell('word'); u.onend = u.onerror = () => { tell('end'); fin() }
    if (onDone) setTimeout(fin, 15_000)
    window.speechSynthesis.speak(u)
  } catch { onDone?.() }
}
export function stopSpeaking() { try { window.speechSynthesis?.cancel() } catch { /* */ } }
