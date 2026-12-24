import { AlertTriangle } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { acceptConsent, acknowledge, declineConsent, useAccess } from '../access'

const WARNINGS = [
  'AI can misunderstand instructions.',
  'Bobo may click incorrect elements.',
  'Incorrect input may affect external websites.',
  'Some actions may change account information.',
  'High-impact operations require explicit confirmation, by your own tap on the phone.',
  'Browser automation may fail or produce unexpected results.',
  'If you use an AI provider, the text of the pages Bobo works on is sent to it.',
  'You remain responsible for reviewing important actions.',
]
/** Shown before every new consent. Nothing connects until the box is ticked and the button pressed. */
export function AccessDialog() {
  const status = useAccess((s) => s.status)
  const open = status === 'WARNING_REQUIRED' || status === 'WAITING_FOR_CONSENT', ticked = status === 'WAITING_FOR_CONSENT'
  return (
    <Modal open={open} onClose={declineConsent} title="Enable Bobo Chromium Access?">
      <div data-testid="access-dialog">
        <p className="text-[15px] text-muted">Bobo will be able to interact with authorized browser websites and perform actions on your behalf.</p>
        <ul className="mt-4 space-y-2 rounded-2xl bg-amber-500/10 p-4 text-[14px]">
          {WARNINGS.map((w) => <li key={w} className="flex gap-2.5"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" aria-hidden /><span>{w}</span></li>)}
        </ul>
        <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 text-[14px] font-medium">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-accent)]" checked={ticked} onChange={(e) => acknowledge(e.target.checked)} />
          I have read this. I understand the risks and will review important actions.
        </label>
        <div className="mt-5 flex justify-end gap-2"><Button onClick={declineConsent}>Cancel</Button><Button variant="primary" disabled={!ticked} onClick={() => void acceptConsent()}>Enable access</Button></div>
      </div>
    </Modal>
  )
}
