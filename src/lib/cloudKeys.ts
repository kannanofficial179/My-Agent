import { getApiKey, setApiKey } from '@/agent/online'
import { getSearchKey, setSearchKey } from '@/streaming/search'
import { useAuth } from './auth'
import { getFirebaseApp } from './firebase'

/**
 * API keys the user chooses to keep in their own Google account (Firestore `users/{uid}/private/keys`, readable only by
 * that account under firestore.rules). They are saved only when Save is pressed and are never part of backup files.
 */
export type KeyName = 'openai' | 'youtube'
const local: Record<KeyName, { get: () => string; set: (v: string) => void }> = { openai: { get: getApiKey, set: setApiKey }, youtube: { get: getSearchKey, set: setSearchKey } }

async function ref(uid: string) {
  const fs = await import('firebase/firestore')
  return { fs, doc: fs.doc(fs.getFirestore(getFirebaseApp()), 'users', uid, 'private', 'keys') }
}
const within = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('Google didn’t answer in time.')), 15_000))])

export async function saveKeyToGoogle(name: KeyName): Promise<{ ok: boolean; message: string }> {
  const value = local[name].get()
  const user = useAuth.getState().user
  if (!user) return { ok: false, message: 'Saved on this device only. Sign in with Google (Profile & account) to store it in your account.' }
  if (!navigator.onLine) return { ok: false, message: 'Saved on this device. You’re offline, so press Save again when you’re connected.' }
  try {
    const { fs, doc } = await ref(user.uid)
    await within(fs.setDoc(doc, { [name]: value || fs.deleteField() }, { merge: true }))
    return { ok: true, message: value ? 'Saved to your Google account.' : 'Removed from your Google account.' }
  } catch (e) {
    const denied = (e as { code?: string }).code === 'permission-denied'
    return { ok: false, message: denied ? 'Google refused: publish the rules from firestore.rules in your Firebase console.' : `Saved on this device, but not to Google: ${e instanceof Error ? e.message : 'unknown error'}` }
  }
}

/** On sign-in, fill in keys this device doesn't have yet. A key already typed here is never overwritten. */
export async function restoreKeys() {
  const user = useAuth.getState().user
  if (!user || !navigator.onLine) return
  try {
    const { fs, doc } = await ref(user.uid)
    const data = (await within(fs.getDoc(doc))).data() as Partial<Record<KeyName, string>> | undefined
    for (const name of Object.keys(local) as KeyName[]) if (data?.[name] && !local[name].get()) local[name].set(data[name]!)
  } catch { /* the keys can still be typed in */ }
}
