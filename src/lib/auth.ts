import { create } from 'zustand'
import { firebaseConfigured, getFirebaseApp } from './firebase'

export interface CloudUser { uid: string; name: string; email: string; photo?: string }
const SKIP_KEY = 'gm-auth-skipped'
const readSkip = () => { try { return localStorage.getItem(SKIP_KEY) === '1' } catch { return false } }

interface AuthState {
  /** True once Firebase has told us whether someone is signed in (immediately true when cloud isn't configured). */
  ready: boolean
  user: CloudUser | null
  skipped: boolean
  busy: boolean
  error: string | null
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  skip: () => void
}

const friendly = (e: unknown): string => {
  const code = (e as { code?: string })?.code ?? ''
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return ''
  if (code === 'auth/network-request-failed') return 'No internet connection. Check your network and try again.'
  if (code === 'auth/unauthorized-domain') return 'This web address isn’t authorised in Firebase (Authentication → Settings → Authorized domains).'
  if (code === 'auth/operation-not-allowed') return 'Google sign-in isn’t enabled yet (Firebase console → Authentication → Sign-in method → Google).'
  if (code === 'auth/popup-blocked') return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.'
  return e instanceof Error ? e.message : 'Sign-in failed. Please try again.'
}

export const useAuth = create<AuthState>((set) => ({
  ready: !firebaseConfigured, user: null, skipped: readSkip(), busy: false, error: null,
  async signIn() {
    set({ busy: true, error: null })
    try {
      const { getAuth, GoogleAuthProvider, signInWithPopup } = await import('firebase/auth')
      const provider = new GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' })
      await signInWithPopup(getAuth(getFirebaseApp()), provider)   // the listener below publishes the user
      try { localStorage.removeItem(SKIP_KEY) } catch { /* */ }
      set({ skipped: false })
    } catch (e) { set({ error: friendly(e) || null }) } finally { set({ busy: false }) }
  },
  async signOut() {
    try { const { getAuth, signOut } = await import('firebase/auth'); await signOut(getAuth(getFirebaseApp())) } catch { /* */ }
    set({ user: null })
  },
  skip() { try { localStorage.setItem(SKIP_KEY, '1') } catch { /* */ } set({ skipped: true }) },
}))

let started = false
/** Starts listening for sign-in changes. Firebase restores the previous session from the browser, even offline. */
export async function startAuth(onSignedIn?: (u: CloudUser) => void) {
  if (started || !firebaseConfigured) return
  started = true
  try {
    const { getAuth, onAuthStateChanged } = await import('firebase/auth')
    onAuthStateChanged(getAuth(getFirebaseApp()), (u) => {
      const user = u ? { uid: u.uid, name: u.displayName ?? u.email ?? 'Player', email: u.email ?? '', photo: u.photoURL ?? undefined } : null
      useAuth.setState({ user, ready: true })
      if (user) onSignedIn?.(user)
    })
  } catch (e) { useAuth.setState({ ready: true, error: friendly(e) }) }
}
