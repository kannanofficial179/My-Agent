import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { pack } from './codec'
import { makeInvite, newSession, spend } from './pairing'
import { joinWith, reset, useShare } from './manager'
import { PhoneStage, type StageMode } from './ui/PhoneStage'

const sdp = 'v=0\r\na=fingerprint:sha-256 AA:BB\r\n'
const code = (o: Parameters<typeof makeInvite>[4] = Date.now(), ttl?: number, k: 'offer' | 'answer' = 'offer', sid = newSession()) => pack(makeInvite(k, sid, { id: 'peer-device', name: 'Anu’s phone' }, sdp, o, ttl))
beforeEach(() => { vi.stubGlobal('RTCPeerConnection', class {}); localStorage.clear(); reset() })
afterEach(() => { reset(); vi.unstubAllGlobals() })

describe('opening a pairing link', () => {
  it('a valid code shows the real device that sent it and waits for the person to connect', async () => {
    expect(await joinWith(await code())).toBeNull()
    expect(useShare.getState()).toMatchObject({ role: 'receive', phase: 'found', peer: { name: 'Anu’s phone' } })
  })
  it('accepts the full link as well as the bare code', async () => { expect(await joinWith(`https://x.test/#/share/join?c=${await code()}`)).toBeNull(); expect(useShare.getState().phase).toBe('found') })
  it('refuses garbage, expired and already-used codes without leaving a session behind', async () => {
    expect(await joinWith('not-a-code')).toMatch(/isn’t a Hobbay pairing code|not valid/)
    expect(await joinWith(await code(Date.now() - 600_000, 1000))).toMatch(/expired/)
    const sid = newSession(); const first = await code(Date.now(), undefined, 'offer', sid); spend(makeInvite('offer', sid, { id: 'p', name: 'x' }, sdp))
    expect(await joinWith(first)).toMatch(/already used/)
    expect(useShare.getState().phase).not.toBe('found')
  })
  it('a reply code with no open invitation is explained, not accepted', async () => { expect(await joinWith(await code(Date.now(), undefined, 'answer'))).toMatch(/no open invitation/) })
  it('a blocked device is refused', async () => {
    const { block } = await import('./settings'); block({ did: 'peer-device', name: 'Anu’s phone' })
    expect(await joinWith(await code())).toMatch(/blocked/)
  })
})

describe('the two-phone scene', () => {
  const modes: StageMode[] = ['idle', 'searching', 'found', 'linking', 'connected', 'transferring', 'done', 'error']
  it.each(modes)('describes %s truthfully to assistive tech', (m) => {
    render(<PhoneStage mode={m} you="Mine" peer={m === 'searching' || m === 'idle' ? null : 'Anu’s phone'} progress={0.4} nfc={{ ok: false, text: 'NFC unavailable on this browser/device' }} />)
    const label = screen.getByRole('img').getAttribute('aria-label')!
    if (m === 'searching') expect(label).toMatch(/Looking for nearby/)
    if (m === 'connected') expect(label).toMatch(/Connected to Anu/)
    if (m === 'transferring') expect(label).toMatch(/40 percent/)
    if (m === 'done') expect(label).toMatch(/verified/)
    expect(screen.getByText('NFC unavailable on this browser/device')).toBeTruthy()
  })
  it('never names a nearby device while still searching', () => {
    render(<PhoneStage mode="searching" you="Mine" peer="Ghost" />)
    expect(screen.queryByText('Ghost')).toBeNull(); expect(screen.getByText('Nearby device')).toBeTruthy()
  })
})
