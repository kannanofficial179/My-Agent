import { firebaseConfigured, getFirebaseApp } from '@/lib/firebase'
import { randomId } from './codec'

/**
 * The rendezvous that makes a short pairing code possible: a tiny, expiring Firestore document holds the connection description
 * of the device that is waiting, and the answer coming back. No file or note ever goes through it — only two encrypted
 * connection descriptions, deleted when pairing ends. The document id IS the code, rules allow reading one document by id
 * but never listing them, and each code can be claimed once.
 * It needs the Firebase project configured, the rules in firestore.rules published, and Anonymous sign-in switched on (or a
 * signed-in Google account). When any of that is missing, `signalingStatus()` says so and the QR-only pairing keeps working.
 */
export type SignalStatus = { ok: true } | { ok: false; reason: 'not-configured' | 'offline' | 'blocked'; message: string }
export const signalingStatus = (): SignalStatus => !firebaseConfigured ? { ok: false, reason: 'not-configured', message: 'Short codes need Hobbay’s cloud connection, which isn’t set up here. Use the QR code instead.' }
  : typeof navigator !== 'undefined' && navigator.onLine === false ? { ok: false, reason: 'offline', message: 'You’re offline. Short codes need the internet to introduce the two devices; the QR code still works.' } : { ok: true }

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'          // no 0/O/1/I: easy to read aloud
export const CODE_LEN = 8
export const newRoomCode = () => { const b = crypto.getRandomValues(new Uint8Array(CODE_LEN)); return [...b].map((x) => ALPHABET[x % 32]).join('') }
export const prettyCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').slice(0, CODE_LEN)
export const validCode = (c: string) => c.length === CODE_LEN && [...c].every((x) => ALPHABET.includes(x))

// ----- guess limiter: five wrong codes locks entering codes on this device for five minutes
const GUESS = 'gm-share-guesses'
export function guessLock(now = Date.now()): number {
  try { const g = JSON.parse(localStorage.getItem(GUESS) ?? '{}') as { n?: number; until?: number }; return g.until && g.until > now ? Math.ceil((g.until - now) / 1000) : 0 } catch { return 0 }
}
export function recordGuess(wrong: boolean, now = Date.now()) {
  try {
    if (!wrong) return localStorage.removeItem(GUESS)
    const g = JSON.parse(localStorage.getItem(GUESS) ?? '{}') as { n?: number; until?: number }; const n = (g.until && g.until > now ? 0 : g.n ?? 0) + 1
    localStorage.setItem(GUESS, JSON.stringify(n >= 5 ? { n: 0, until: now + 5 * 60_000 } : { n }))
  } catch { /* private mode */ }
}

async function fs() {
  const m = await import('firebase/firestore'); const a = await import('firebase/auth')
  const app = getFirebaseApp(); const auth = a.getAuth(app)
  if (!auth.currentUser) { try { await a.signInAnonymously(auth) } catch (e) { throw new SignalError((e as { code?: string })?.code === 'auth/operation-not-allowed' ? 'Anonymous sign-in is switched off in Firebase (Authentication → Sign-in method → Anonymous). Use the QR code, or sign in with Google.' : 'Couldn’t reach the introduction service.') } }
  return { ...m, db: m.getFirestore(app), uid: auth.currentUser!.uid }
}
export class SignalError extends Error {}
const explain = (e: unknown) => { const c = (e as { code?: string })?.code; return e instanceof SignalError ? e : new SignalError(c === 'permission-denied' ? 'The introduction service refused this. Its rules (firestore.rules → shareRooms) may not be published yet.' : c === 'unavailable' ? 'Can’t reach the introduction service.' : 'The short code service failed.') }

/** The waiting device registers its invitation under a fresh code. */
export async function openRoom(packedOffer: string, ttlMs: number): Promise<{ code: string; close: () => Promise<void>; onAnswer: (cb: (packed: string) => void) => () => void }> {
  try {
    const f = await fs(); let code = ''
    for (let i = 0; i < 4; i++) { code = newRoomCode(); const ref = f.doc(f.db, 'shareRooms', code); if (!(await f.getDoc(ref).catch(() => null))?.exists()) break }
    const ref = f.doc(f.db, 'shareRooms', code)
    await f.setDoc(ref, { owner: f.uid, offer: packedOffer, claimed: false, exp: f.Timestamp.fromMillis(Date.now() + ttlMs), nonce: randomId(6) })
    return { code, close: () => f.deleteDoc(ref).catch(() => undefined), onAnswer: (cb) => f.onSnapshot(ref, (s) => { const a = s.data()?.answer as string | undefined; if (a) cb(a) }, () => undefined) }
  } catch (e) { throw explain(e) }
}
/** The joining device claims the code (once) and receives the invitation. Counts wrong codes. */
export async function claimRoom(code: string): Promise<{ offer: string; answer: (packed: string) => Promise<void> }> {
  const lock = guessLock(); if (lock) throw new SignalError(`Too many wrong codes. Try again in ${Math.ceil(lock / 60)} minute${lock > 60 ? 's' : ''}.`)
  try {
    const f = await fs(); const ref = f.doc(f.db, 'shareRooms', code)
    const offer = await f.runTransaction(f.db, async (tx) => {
      const s = await tx.get(ref); const d = s.data()
      if (!s.exists() || !d) { recordGuess(true); throw new SignalError('That code isn’t valid, or it has expired.') }
      if (d.exp.toMillis() < Date.now()) throw new SignalError('That code has expired. Ask for a new one.')
      if (d.claimed) throw new SignalError('That code was already used.')
      tx.update(ref, { claimed: true, claimer: f.uid })
      return d.offer as string
    })
    recordGuess(false)
    return { offer, answer: async (packed) => { await f.updateDoc(ref, { answer: packed }) } }
  } catch (e) { throw explain(e) }
}
