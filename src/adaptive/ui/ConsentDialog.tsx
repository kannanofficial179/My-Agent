import { useEffect, useState } from 'react'
import { Button, Modal } from '@/components/ui'
import { fieldClass } from '@/settings/kit'
import { declineLearning, startLearning, useLearning } from '../store'

const WHAT = {
  chrome: { title: 'Learn from your browsing in Chrome?', can: ['The site, title and visible text of pages, on the sites you list here only', 'How long you stay, what you skip, and the order of pages', 'Search words, when the page title shows them'], how: 'The companion looks at the open tab about once a second while this session is on. The text is used on this phone to work out the topic, then dropped.' },
  reader: { title: 'Learn from the in-app browser?', can: ['Pages you open in Hobbay’s in-app browser', 'How long you read each one, and its topic and language'], how: 'Nothing in Chrome or other apps is seen.' },
  chess: { title: 'Learn how you play chess?', can: ['The moves, colour and result of your finished games on Hobbay’s board', 'A chess engine’s check of those moves, done on this device'], how: 'Up to 12 saved games are studied now, and each game you finish while the session is on. Games Bobo played are left out. Your thinking time per move is not stored, so it is not judged.' },
} as const
export function ConsentDialog() {
  const asking = useLearning((s) => s.asking), saved = useLearning((s) => s.settings.sites), [sites, setSites] = useState(''), [error, setError] = useState('')
  useEffect(() => { if (asking) { setSites([...new Set([...(asking.site ? [asking.site] : []), ...saved])].join(', ')); setError('') } }, [asking, saved])
  if (!asking) return null
  const w = WHAT[asking.source]
  return (
    <Modal open onClose={declineLearning} title={w.title}>
      <div className="space-y-4 text-[14px]" data-testid="learning-consent">
        <div><p className="font-medium">Bobo will use</p><ul className="mt-1.5 list-disc space-y-1 pl-5 text-muted">{w.can.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><p className="font-medium">Bobo will never use</p><p className="mt-1 text-muted">Passwords, anything typed in a field, messages, mail, payments, sign-in pages, incognito tabs, the camera or the microphone. It never likes, follows, comments, buys or shares because of what it learned.</p></div>
        <p className="text-muted">{w.how} What is observed stays on this device. A preference you confirm also joins Bobo’s memory, which is included in cloud sync if you use it. You can correct, export or delete everything at any time.</p>
        {asking.source === 'chrome' && <label className="block font-medium">Sites to learn from<input className={`${fieldClass} mt-1.5`} value={sites} onChange={(e) => setSites(e.target.value)} placeholder="youtube.com, instagram.com" autoCapitalize="none" spellCheck={false} /></label>}
        {error && <p role="alert" className="text-red-600">{error}</p>}
        <div className="flex justify-end gap-2"><Button onClick={declineLearning}>Cancel</Button><Button variant="primary" onClick={() => void startLearning(asking.source, sites.split(/[\s,]+/)).then((e) => { if (e) setError(e) })}>Start learning</Button></div>
      </div>
    </Modal>
  )
}
