import type { ReactNode } from 'react'
import { useStore } from 'zustand'
import { BarChart3, ShieldCheck, WifiOff } from 'lucide-react'
import { Card } from './ui'
import { Disclosure } from '@/settings/kit'
import { running } from '@/update/build'
import { updater } from '@/update/updater'

// The licence text chess.js requires to travel with the app (node_modules/chess.js/LICENSE).
const CHESS_JS_LICENCE = `Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`

const OTHERS = [
  ['React', 'MIT'], ['Framer Motion', 'MIT'], ['Zustand', 'MIT'], ['Zod', 'MIT'], ['Workbox', 'MIT'], ['idb', 'ISC'], ['Lucide icons', 'ISC'],
  ['Firebase SDK', 'Apache-2.0'], ['Vosk browser and its speech model', 'Apache-2.0'],
] as const

function Fact({ icon, name, value }: { icon: ReactNode; name: string; value: string }) {
  return <div className="flex items-start gap-3 py-3 text-sm"><span className="mt-0.5 text-accent">{icon}</span><div className="min-w-0"><p className="font-medium">{name}</p><p className="text-muted">{value}</p></div></div>
}

export function AboutCard({ source = updater }: { source?: typeof updater }) {
  const offline = useStore(source.store, (s) => s.offlineReady)
  const engineLicence = `${import.meta.env.BASE_URL}engine/LICENSE-stockfish-GPL3.txt`
  return (
    <Card className="upd-in upd-late">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/10 text-accent"><ShieldCheck size={20} /></span>
        <div className="min-w-0"><h2 className="text-xl font-semibold leading-tight">About &amp; licences</h2><p className="text-xs text-muted">Hobbay{running.version ? ` ${running.version}` : ''}</p></div>
      </div>
      <div className="mt-2 divide-y divide-line">
        <Fact icon={<WifiOff size={17} />} name="Offline use" value={offline === null ? 'Checking whether the app is saved on this device…'
          : offline ? 'Ready: the app is saved on this device. Searching and streaming still need the internet.'
            : 'Not available here: the app isn’t saved on this device.'} />
        <Fact icon={<BarChart3 size={17} />} name="Analytics" value="None. No analytics or tracking code is included. Search, streaming, sign-in and sync contact their services when you use them." />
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
