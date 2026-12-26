import { motion } from 'framer-motion'
import { Loader } from '@/components/Loader'
import { Crown, WifiOff } from 'lucide-react'
import { useAuth } from '@/lib/auth'

const GoogleG = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
    <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
  </svg>
)

/** Sign-in screen. Signing in with Google is required to use the app. */
export default function Login() {
  const { signIn, busy, error } = useAuth()
  const offline = typeof navigator !== 'undefined' && !navigator.onLine
  return (
    <div className="grid min-h-full place-items-center px-5 py-10">
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="card w-full max-w-sm p-7 text-center">
        <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-ink text-bg"><Crown size={26} /></div>
        <h1 className="text-[26px] font-semibold tracking-tight">Hobbay</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">Sign in to keep your games, notes, tasks and music safe in the cloud and pick up on any device.</p>
        <button onClick={() => void signIn()} disabled={busy || offline} className="mt-6 flex w-full items-center justify-center gap-3 rounded-2xl border border-line bg-surface-1 px-4 py-3 text-[15px] font-medium shadow-sm transition hover:bg-surface-2 active:scale-[0.99] disabled:opacity-60">
          {busy ? <Loader size={18} /> : <GoogleG />}{busy ? 'Opening Google…' : 'Continue with Google'}
        </button>
        {offline && <p role="status" className="mt-3 flex items-center justify-center gap-1.5 text-[12.5px] text-muted"><WifiOff size={13} />You’re offline — connect to the internet to sign in.</p>}
        {error && <p role="alert" className="mt-3 text-[13px] text-[#b4506a]">{error}</p>}
        <p className="mt-5 text-[11.5px] leading-relaxed text-muted">Once you’re signed in, the app keeps working offline on this device, and a private cloud copy that only you can open keeps everything safe.</p>
        <p className="mt-3 text-[11.5px] text-muted"><a className="underline" href="#/privacy">Privacy Policy</a> · <a className="underline" href="#/terms">Terms of Service</a><br />© 2026 Hobbay. All rights reserved.</p>
      </motion.div>
    </div>
  )
}
