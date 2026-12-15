import { useEffect, useState } from 'react'
import { Share2 } from 'lucide-react'
import { Button } from '@/components/ui'
import { Row, Section, Switch, fieldClass } from '@/settings/kit'
import { forgetTrusted, patchShare, unblock, useShareSettings, type Visibility } from '../settings'
import { clearRecords, clearSharedFiles, listRecords, sharedFilesBytes } from '../history'
import { nfcSupport } from '../nfc'
import { rtcSupported } from '../rtc'

const mb = (n: number) => `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`
export function ShareSettings() {
  const s = useShareSettings(); const [bytes, setBytes] = useState(0); const [count, setCount] = useState(0)
  const refresh = () => { void sharedFilesBytes().then(setBytes); void listRecords().then((r) => setCount(r.length)) }
  useEffect(refresh, [])
  const nfc = nfcSupport()
  return (
    <div className="space-y-6">
      <Section title="Share & Nearby Sharing" icon={Share2} description="Send playlists, tasks, notes, routines, files and more to another device. Everything is encrypted, needs the other person’s approval, and stays on your devices.">
        <Row label="Enable Hobbay Share" desc="Turns sharing on or off completely."><Switch label="Enable Hobbay Share" checked={s.enabled} onChange={(enabled) => patchShare({ enabled })} /></Row>
        <Row label="Device display name" desc="What the other person sees."><input aria-label="Device display name" value={s.deviceName} maxLength={40} onChange={(e) => patchShare({ deviceName: e.target.value })} className={`${fieldClass} max-w-[200px]`} /></Row>
        <Row label="Device visibility" desc="Who may send you things. Everyone still needs your approval for each share.">
          <select aria-label="Device visibility" value={s.visibility} onChange={(e) => patchShare({ visibility: e.target.value as Visibility })} className={`${fieldClass} max-w-[220px]`}><option value="everyone">Everyone who pairs with me</option><option value="approved">Approved devices only</option><option value="hidden">Hidden (not receiving)</option></select></Row>
        <Row label="Allow incoming requests"><Switch label="Allow incoming requests" checked={s.allowIncoming} onChange={(allowIncoming) => patchShare({ allowIncoming })} /></Row>
        <Row label="Auto-accept from trusted devices" desc="Off by default. Personal content (notes, rules, routines, files) always asks first."><Switch label="Auto-accept from trusted devices" checked={s.autoAcceptTrusted} onChange={(autoAcceptTrusted) => patchShare({ autoAcceptTrusted })} /></Row>
      </Section>

      <Section title="Pairing" description="Pairing methods this device can really use.">
        <Row label="QR code" desc="Show a code on one device, scan it on the other."><span className="text-[13px] text-good">Available</span></Row>
        <Row label="Direct connection (WebRTC)" desc="Phone to phone, no file passes through a server."><span className={rtcSupported() ? 'text-[13px] text-good' : 'text-[13px] text-bad'}>{rtcSupported() ? 'Available' : 'Not supported'}</span></Row>
        <Row label="NFC" desc={nfc.ok ? 'Can read and write NFC tags. Two phones cannot exchange data by touching — browsers don’t allow it.' : nfc.message}><span className={nfc.ok ? 'text-[13px] text-good' : 'text-[13px] text-muted'}>{nfc.ok ? 'Tags only' : 'Unavailable'}</span></Row>
        <Row label="Pairing code lifetime" desc="Each code works once, then expires."><select aria-label="Pairing code lifetime" value={s.inviteMinutes} onChange={(e) => patchShare({ inviteMinutes: Number(e.target.value) })} className={`${fieldClass} max-w-[140px]`}>{[2, 5, 10, 15].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></Row>
        <Row label="Largest transfer" desc="Received data is held in memory until it is verified, so keep this modest on phones."><select aria-label="Largest transfer" value={s.maxMB} onChange={(e) => patchShare({ maxMB: Number(e.target.value) })} className={`${fieldClass} max-w-[140px]`}>{[25, 100, 250, 500].map((m) => <option key={m} value={m}>{m} MB</option>)}</select></Row>
      </Section>

      <Section title="Network" description="Direct connections use a STUN server to find a route. If two devices are on networks that block each other, a TURN relay you run yourself is needed — Hobbay doesn’t provide one, and your credentials stay on this device.">
        <Row label="STUN server"><input aria-label="STUN server" value={s.ice.stun[0] ?? ''} onChange={(e) => patchShare({ ice: { ...s.ice, stun: e.target.value.trim() ? [e.target.value.trim()] : [] } })} placeholder="stun:stun.example.com:3478" className={`${fieldClass} max-w-[260px]`} /></Row>
        <Row label="TURN relay URL" desc="Optional."><input aria-label="TURN relay URL" value={s.ice.turn?.url ?? ''} onChange={(e) => patchShare({ ice: { ...s.ice, turn: { url: e.target.value.trim(), username: s.ice.turn?.username ?? '', credential: s.ice.turn?.credential ?? '' } } })} placeholder="turn:turn.example.com:3478" className={`${fieldClass} max-w-[260px]`} /></Row>
        {!!s.ice.turn?.url && <><Row label="TURN username"><input aria-label="TURN username" autoComplete="off" value={s.ice.turn.username} onChange={(e) => patchShare({ ice: { ...s.ice, turn: { ...s.ice.turn!, username: e.target.value } } })} className={`${fieldClass} max-w-[200px]`} /></Row>
          <Row label="TURN password"><input aria-label="TURN password" type="password" autoComplete="off" value={s.ice.turn.credential} onChange={(e) => patchShare({ ice: { ...s.ice, turn: { ...s.ice.turn!, credential: e.target.value } } })} className={`${fieldClass} max-w-[200px]`} /></Row></>}
      </Section>

      <Section title="Devices" description="Approved devices can send without being asked to pair again. Blocked devices are refused.">
        {s.trusted.length === 0 && s.blocked.length === 0 && <p className="py-4 text-[13px] text-muted">No approved or blocked devices.</p>}
        {s.trusted.map((d) => <Row key={d.did} label={d.name} desc="Approved"><Button size="sm" onClick={() => forgetTrusted(d.did)}>Remove</Button></Row>)}
        {s.blocked.map((d) => <Row key={d.did} label={d.name} desc="Blocked"><Button size="sm" onClick={() => unblock(d.did)}>Unblock</Button></Row>)}
      </Section>

      <Section title="History & storage" description="Transfer history is a list of what was shared. Files you received are kept separately.">
        <Row label="Storage received" desc={`${mb(bytes)} of received files`}><Button size="sm" variant="danger" disabled={!bytes} onClick={() => void clearSharedFiles().then(refresh)}>Delete received files</Button></Row>
        <Row label="Transfer history" desc={`${count} record${count === 1 ? '' : 's'}. Clearing it doesn’t delete received files.`}><Button size="sm" variant="danger" disabled={!count} onClick={() => void clearRecords().then(refresh)}>Clear sharing history</Button></Row>
      </Section>

      <Section title="Privacy & permissions">
        <div className="space-y-2 py-4 text-[13px] leading-relaxed text-muted">
          <p>Nothing is shared without you choosing it, and nothing is received without the other person accepting.</p>
          <p>Connections are encrypted end to end. Both people confirm a six-digit number that proves nobody is in the middle.</p>
          <p>Pairing codes carry a device name and connection details only, expire in minutes and work once. No account, email or content is in them.</p>
          <p>Camera is used only while you scan a code; NFC only when you press an NFC button. Locked pages stay locked: their content can’t be picked for sharing.</p>
          <p>Received files are never opened or run by Hobbay. Programs and scripts are refused.</p>
        </div>
      </Section>
    </div>
  )
}
