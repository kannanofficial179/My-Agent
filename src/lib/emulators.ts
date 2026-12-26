/** Tests only: points Firebase at the local emulators. Only a build made with `--mode emulator` contains this. */
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential, signOut } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { connectStorageEmulator, getStorage } from 'firebase/storage'
import { getFirebaseApp } from './firebase'

const app = getFirebaseApp()
connectAuthEmulator(getAuth(app), 'http://127.0.0.1:9099', { disableWarnings: true })
connectFirestoreEmulator(getFirestore(app), '127.0.0.1', 8085)
connectStorageEmulator(getStorage(app), '127.0.0.1', 9199)
/** The emulator's own stand-in for the Google window. */
Object.assign(window, { emu: {
  signIn: async (email: string) => (await signInWithCredential(getAuth(app), GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name: email.split('@')[0] })))).user.uid,
  signOut: () => signOut(getAuth(app)),
} })
