import type { ReactNode } from 'react'
import { useStore } from 'zustand'
import { BarChart3, FileText, Lock, WifiOff } from 'lucide-react'
import { Card } from './ui'
import { Disclosure } from '@/settings/kit'
import { updater } from '@/update/updater'

/** The version people see in About. */
export const APP_VERSION_LABEL = '18.07'

// The licence text chess.js requires to travel with the app (node_modules/chess.js/LICENSE).
const CHESS_JS_LICENCE = `Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`

const OTHERS = [
  ['React', 'MIT'], ['Framer Motion', 'MIT'], ['Zustand', 'MIT'], ['Zod', 'MIT'], ['Workbox', 'MIT'], ['idb', 'ISC'], ['Lucide icons', 'ISC'],
  ['Google cloud library', 'Apache-2.0'], ['Mediabunny', 'MPL-2.0'], ['Dolby sound decoder: FFmpeg libavcodec', 'LGPL-2.1'], ['Vosk browser and its speech model', 'Apache-2.0'],
] as const

function Fact({ icon, name, value }: { icon: ReactNode; name: string; value: string }) {
  return <div className="flex items-start gap-3 py-3 text-sm"><span className="mt-0.5 text-accent">{icon}</span><div className="min-w-0"><p className="font-medium">{name}</p><p className="text-muted">{value}</p></div></div>
}

/** The developer credit: always the first thing in Settings → About. */
export function DeveloperCredit() {
  return (
      <section aria-label="Developer credit" data-testid="developer-credit" className="upd-in relative mb-4 overflow-hidden rounded-3xl border border-[#f1c9a5]/50 bg-gradient-to-br from-[#fff7ec]/90 via-[#fdebd9]/70 to-[#f8d9bd]/60 p-6 text-center shadow-[0_10px_40px_-18px_rgba(200,120,60,.45)] backdrop-blur-xl dark:border-[#e9b98a]/20 dark:from-[#3a3027]/80 dark:via-[#33291f]/70 dark:to-[#2d241b]/70">
        <span aria-hidden className="pointer-events-none absolute -right-10 -top-12 size-40 rounded-full bg-[#f6b98a]/25 blur-2xl" />
        <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="Hobbay app icon" width={72} height={72} className="relative mx-auto size-[72px] rounded-[22px] shadow-[0_8px_24px_-8px_rgba(160,90,40,.5)] ring-1 ring-white/70 transition duration-500 hover:scale-105" />
        <p className="relative mt-4 text-[11px] font-medium uppercase tracking-[.16em] text-[#a8683a] dark:text-[#e9b98a]">Hobbay – Personal AI Assistant</p>
        <p className="relative mt-3 text-[13.5px] text-muted">Developed with care by</p>
        <p className="relative text-[26px] font-semibold leading-tight tracking-tight text-ink">Kannan.C</p>
        <p className="relative mt-3 text-[12px] text-muted">Hobbay · Version {APP_VERSION_LABEL}</p>
        <p className="relative mt-1 text-[12px] text-muted">© 2026 Hobbay. All rights reserved.</p>
      </section>
  )
}

export function AboutCard({ source = updater }: { source?: typeof updater }) {
  const offline = useStore(source.store, (s) => s.offlineReady)
  const engineLicence = `${import.meta.env.BASE_URL}engine/LICENSE-stockfish-GPL3.txt`
  return (
    <Card className="upd-in upd-late">
      <h2 className="text-xl font-semibold leading-tight">About &amp; licences</h2>
      <div className="mt-2 divide-y divide-line">
        <Disclosure title="About Hobbay" hint="What it is and who owns it">
          <p>Hobbay is a personal AI assistant for tasks, notes, music, games and more. It runs mostly on your own device.</p>
          <p className="mt-2">Hobbay, including its original designs, branding, software, workflows and proprietary implementation, is protected by applicable intellectual-property laws. Unauthorized copying, reproduction, redistribution or commercial exploitation is prohibited.</p>
        </Disclosure>
        <div className="flex flex-wrap gap-x-5 gap-y-1 py-3 text-sm">
          <a className="inline-flex items-center gap-1.5 font-medium text-accent underline" href="#/privacy"><Lock size={14} />Privacy Policy</a>
          <a className="inline-flex items-center gap-1.5 font-medium text-accent underline" href="#/terms"><FileText size={14} />Terms of Service</a>
        </div>
        <Fact icon={<WifiOff size={17} />} name="Offline use" value={offline === null ? 'Checking whether the app is saved on this device…'
          : offline ? 'Ready: the app is saved on this device. Searching and streaming still need the internet.'
            : 'Not available here: the app isn’t saved on this device.'} />
        <Fact icon={<BarChart3 size={17} />} name="Analytics" value="None. No analytics or tracking code is included. Search, streaming, sign-in and sync contact their services when you use them." />
        <p className="pt-3 text-[11px] font-medium uppercase tracking-wider text-muted">Open-source licences</p>
        <Disclosure title="Chess rules: chess.js" hint="BSD 2-Clause licence">
          <p className="whitespace-pre-line text-xs leading-relaxed">{CHESS_JS_LICENCE}</p>
        </Disclosure>
        <Disclosure title="Chess engine: Stockfish 19" hint="GPL-3.0 licence">
          <p>Stockfish runs on your device. It is free software under the GNU General Public License, version 3.</p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            <a className="font-medium text-accent underline" href={engineLicence} target="_blank" rel="noreferrer">Read the licence</a>
            <a className="font-medium text-accent underline" href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noreferrer">Source code</a>
          </p>
        </Disclosure>
        <Disclosure title="Assistant animation" hint="GadMotions on IconScout">
          <p><a className="text-accent underline" href="https://iconscout.com/lottie-animations/claude-icon-loading" target="_blank" rel="noopener noreferrer">Claude Icon Loading</a> by <a className="text-accent underline" href="https://iconscout.com/contributors/gadxmt" target="_blank" rel="noopener noreferrer">GadMotions</a>, shown while the assistant is working.</p>
        </Disclosure>
        <Disclosure title="Other open-source software" hint={`${OTHERS.length} libraries`}>
          <ul className="space-y-1">{OTHERS.map(([name, licence]) => <li key={name} className="flex justify-between gap-3"><span>{name}</span><span className="shrink-0">{licence}</span></li>)}</ul>
        </Disclosure>
      </div>
    </Card>
  )
}
