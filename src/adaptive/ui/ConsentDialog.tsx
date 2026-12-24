import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Button, Modal } from '@/components/ui'
import { acceptLearning, declineLearning, useLearning } from '../store'

const WHAT = {
  browser: { title: 'Learn from your browsing in Hobbay?', can: ['The site and title of pages you open in Hobbay’s browser, while it is on screen', 'How long you stay on each one, and its topic and language', 'A page’s text, but only when you already asked for that page to be read'], how: 'This starts whenever you open the browser, until you switch it off. After you follow a link inside a website, Hobbay can’t tell which page you are on, so that is not used.' },
  chess: { title: 'Learn how you play chess?', can: ['The moves, colour and result of your finished games on Hobbay’s board', 'A chess engine’s check of those moves, done on this device'], how: 'Up to 12 saved games are studied now, and each game you finish while the session is on. Games Bobo played are left out. Your thinking time per move is not stored, so it is not judged.' },
} as const
export function ConsentDialog() {
  const asking = useLearning((s) => s.asking), [error, setError] = useState(''), onScreen = useLocation().pathname === '/browser'
  if (!asking) return null
  const w = WHAT[asking.source]
  return (
    <Modal open onClose={declineLearning} title={w.title}>
      <div className="space-y-4 text-[14px]" data-testid="learning-consent">
        <div><p className="font-medium">Bobo will use</p><ul className="mt-1.5 list-disc space-y-1 pl-5 text-muted">{w.can.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div><p className="font-medium">Bobo will never use</p><p className="mt-1 text-muted">Passwords, anything typed in a field, messages, mail, payments, sign-in pages, the camera or the microphone. It never likes, follows, comments, buys or shares because of what it learned.</p></div>
        <p className="text-muted">{w.how} What is observed stays on this device. A preference you confirm also joins Bobo’s memory, which is included in cloud sync if you use it. You can correct, export or delete everything at any time.</p>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        <div className="flex justify-end gap-2"><Button onClick={declineLearning}>Cancel</Button><Button variant="primary" onClick={() => void acceptLearning(asking.source, onScreen).then((e) => { if (e) setError(e) })}>Start learning</Button></div>
      </div>
    </Modal>
  )
}
