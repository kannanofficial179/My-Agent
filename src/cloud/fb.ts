/** The existing Firebase app, for Hobbay Cloud: who is signed in, the database, the storage, and what an error means. */
import { useAuth } from '@/lib/auth'
import { getFirebaseApp } from '@/lib/firebase'

export async function fs() { const f = await import('firebase/firestore'); return { ...f, db: f.getFirestore(getFirebaseApp()) } }
export async function st() {
  const s = await import('firebase/storage'); const storage = s.getStorage(getFirebaseApp())
  storage.maxOperationRetryTime = 20_000; storage.maxUploadRetryTime = 120_000
  return { ...s, storage }
}
/** The signed-in account. Always taken from Firebase, never from a parameter. */
export function owner(): string { const u = useAuth.getState().user; if (!u) throw new Error('Sign in to use Cloud.'); return u.uid }
/** Stops work that was started for one account from finishing in another. */
export function still(uid: string) { if (useAuth.getState().user?.uid !== uid) throw new Error('You signed out, so this was stopped.') }

/** Messages stay in everyday words; what exactly went wrong is left in the browser's console for whoever looks after Hobbay. */
export const codeOf = (e: unknown) => (e as { code?: string })?.code ?? ''
export const NOT_ON = 'Cloud isn’t ready to store files yet. Please try again later.'
export function explain(e: unknown): string {
  const c = codeOf(e), status = (e as { status?: number })?.status
  if (c && c !== 'storage/canceled') console.warn('[cloud]', c, status ?? '')
  if (c === 'storage/unauthorized' || c === 'permission-denied') return 'Your account isn’t allowed to do this.'
  if (c === 'storage/unauthenticated' || c === 'unauthenticated') return 'Your sign-in has expired. Sign in again.'
  if (c === 'storage/quota-exceeded' || c === 'resource-exhausted' || status === 402) return 'Cloud is full right now. Please try again later.'
  if (c === 'storage/bucket-not-found' || c === 'storage/no-default-bucket' || (c === 'storage/unknown' && status === 404)) return NOT_ON
  if (c === 'storage/object-not-found') return 'This file is no longer in the cloud.'
  if (c === 'storage/retry-limit-exceeded' || c === 'unavailable') return 'The connection was lost. Try again.'
  if (c === 'not-found') return 'This item was deleted on another device.'
  if (c.startsWith('storage/')) return 'The cloud couldn’t complete this. Try again.'
  return e instanceof Error ? e.message : 'Something went wrong. Try again.'
}
