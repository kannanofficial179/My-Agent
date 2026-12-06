import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

/** Names of any environment variables that are missing from .env (empty when Firebase is fully configured). */
export const missingFirebaseConfig = Object.entries(firebaseConfig).filter(([, v]) => !v).map(([k]) => k)
export const firebaseConfigured = missingFirebaseConfig.length === 0

let app: FirebaseApp | null = null
/** The Firebase app, created on first use. Throws a readable error instead of crashing the whole page at import time. */
export function getFirebaseApp(): FirebaseApp {
  if (!firebaseConfigured) throw new Error(`Cloud sync isn’t set up: .env is missing ${missingFirebaseConfig.join(', ')}.`)
  return (app ??= getApps().length > 0 ? getApp() : initializeApp(firebaseConfig))
}
