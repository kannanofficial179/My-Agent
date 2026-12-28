import { ChevronLeft } from 'lucide-react'

export type LegalKind = 'privacy' | 'terms'
const UPDATED = '28 December 2026'

const H = ({ children }: { children: string }) => <h2 className="mt-6 text-[15px] font-semibold text-ink">{children}</h2>
const P = ({ children }: { children: React.ReactNode }) => <p className="mt-2">{children}</p>

function Privacy() {
  return <>
    <P>Hobbay is built to keep your information on your own device. This page says what stays there, what leaves it, and why.</P>
    <H>What stays on your device</H>
    <P>Your tasks, notes, routines, games, music library, settings and assistant memory are stored in this browser’s storage on your device. Keys you add for plugins are stored encrypted on your device and are left out of backups and cloud sync.</P>
    <P>Driving Mode uses your device’s location, only after you allow it, to work out speed, distance and direction. Positions are used on your device while you drive and are not saved or sent. Only the length of the current journey is kept on this device. If you leave its suggestion switched on, Hobbay also looks at your movement while it is open, to offer Driving Mode.</P>
    <P>Nutrition & Wellness keeps your food and water diary, measurements, goals and any health answers on this device. A copy goes to your account only if you switch that on, and switching it off deletes the copy. Meal photos stay on this device and are kept only if you ask for it.</P>
    <H>What is sent to our cloud</H>
    <P>If you sign in with Google, Hobbay uses Google’s cloud services to sign you in and to keep a private copy of your data so it follows you between your devices. Only your own account can read or change that copy. Photos, videos and files you upload to Hobbay Cloud are kept in the same place, in a folder only your account can open. They stay until you delete them there: signing out, removing the app or disconnecting Google does not delete them. Pairing codes for Hobbay Share hold only short-lived connection details, never your files.</P>
    <H>What is sent to other services, and when</H>
    <P>Only when you use a feature, your request goes straight to the service that answers it: web or encyclopedia search (for example Wikipedia, Wikidata, DuckDuckGo or Brave Search), weather and currency lookups, movie posters (TMDB), YouTube for playing and embedding videos and music, and any plugin you connect yourself. When you scan a packet, its barcode number goes to Open Food Facts. If you agree to food recognition, the meal pictures you choose go to the AI service you connected; your diary and health answers do not. Each of those services has its own privacy policy. Hobbay’s small server functions pass your request on and do not store it.</P>
    <H>What Hobbay does not do</H>
    <P>Hobbay includes no advertising, no analytics and no tracking code, and it does not sell your data. It does not fingerprint your device.</P>
    <H>Automated access</H>
    <P>To protect the service, requests to Hobbay’s servers are counted briefly in memory to limit abuse. They are not stored, and addresses are not written to logs.</P>
    <H>Your choices</H>
    <P>You can export a backup and delete everything stored on this device in Settings → Data, disconnect any plugin at any time (its saved key is deleted from your device), and sign out. “Delete all data” signs you out first and removes the data on this device; it does not by itself erase the private copy kept in your signed-in cloud account.</P>
    <H>Changes</H>
    <P>If this policy changes, the date below changes with it.</P>
  </>
}
function Terms() {
  return <>
    <P>By using Hobbay you agree to these terms. If you do not agree, please do not use the app.</P>
    <H>Using Hobbay</H>
    <P>Hobbay is a personal assistant for your own, lawful use. You are responsible for the content you add and for keeping your device and sign-in safe.</P>
    <H>Ownership and intellectual property</H>
    <P>Copyright © 2026 Hobbay. All rights reserved. Hobbay, including its original designs, branding, software, workflows and proprietary implementation, is protected by applicable intellectual-property laws. Your own content stays yours.</P>
    <H>What you may not do</H>
    <P>Unauthorized copying, reproduction, redistribution, reverse engineering for the purpose of copying, or commercial exploitation of Hobbay is prohibited. You may not use automated tools to scrape or bulk-extract Hobbay’s content or services, to overload them, or to collect content for training AI models.</P>
    <H>Third-party services and open-source software</H>
    <P>Some features rely on third-party services and open-source software under their own licences (listed in Settings → About). Their terms apply to those parts.</P>
    <H>No warranty</H>
    <P>Hobbay is provided “as is”, without warranties of any kind. Features that depend on other services may change or stop working. Please keep your own backups of anything important.</P>
    <H>Limitation of liability</H>
    <P>To the extent the law allows, Hobbay and its developer are not liable for indirect or consequential loss arising from use of the app.</P>
    <H>Changes</H>
    <P>These terms may change; continuing to use Hobbay after a change means you accept it.</P>
  </>
}

/** Public page (reachable before sign-in): Privacy Policy and Terms of Service. */
export default function LegalPage({ kind }: { kind: LegalKind }) {
  const title = kind === 'privacy' ? 'Privacy Policy' : 'Terms of Service'
  return (
    <main className="mx-auto min-h-full max-w-2xl px-5 py-8 text-[14px] leading-relaxed text-muted">
      <a href="#/" onClick={(e) => { if (history.length > 1) { e.preventDefault(); history.back() } }} className="inline-flex items-center gap-1 text-[13px] font-medium text-accent"><ChevronLeft size={16} />Back</a>
      <h1 className="mt-4 text-[26px] font-semibold tracking-tight text-ink">{title}</h1>
      <p className="mt-1 text-[12px]">Hobbay · Last updated {UPDATED}</p>
      {kind === 'privacy' ? <Privacy /> : <Terms />}
      <p className="mt-8 text-[12px]">© 2026 Hobbay. All rights reserved. <a className="font-medium text-accent underline" href={kind === 'privacy' ? '#/terms' : '#/privacy'}>{kind === 'privacy' ? 'Terms of Service' : 'Privacy Policy'}</a></p>
    </main>
  )
}
