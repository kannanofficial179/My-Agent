import type { Invite } from './pairing'

/** WebRTC underneath: STUN for finding a route, optional TURN (the user's own server) when two networks can't reach each other. */
export interface IceConfig { stun: string[]; turn?: { url: string; username: string; credential: string } }
export const DEFAULT_ICE: IceConfig = { stun: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }
export const toIceServers = (c: IceConfig): RTCIceServer[] => [...c.stun.filter(Boolean).map((urls) => ({ urls })), ...(c.turn?.url ? [{ urls: c.turn.url, username: c.turn.username, credential: c.turn.credential }] : [])]

export type LinkState = 'new' | 'connecting' | 'connected' | 'unstable' | 'failed' | 'closed'
/** The part of a data channel the transfer code needs. A real one wraps RTCDataChannel; tests wrap two ends of a memory pipe. */
export interface Channel {
  send(data: string | ArrayBuffer): void
  close(): void
  readonly open: boolean
  /** Resolves when the outgoing buffer has room (back-pressure), or rejects when the channel closes. */
  drain(): Promise<void>
  onMessage(cb: (data: string | ArrayBuffer) => void): void
  onClose(cb: () => void): void
}
const HIGH = 1 << 20; const LOW = 1 << 18
function wrap(dc: RTCDataChannel): Channel {
  dc.binaryType = 'arraybuffer'; dc.bufferedAmountLowThreshold = LOW
  return {
    send: (d) => dc.send(d as string), close: () => dc.close(), get open() { return dc.readyState === 'open' },
    drain: () => (dc.bufferedAmount < HIGH ? Promise.resolve() : new Promise<void>((res, rej) => {
      const done = () => { dc.removeEventListener('bufferedamountlow', ok); dc.removeEventListener('close', no) }
      const ok = () => { done(); res() }; const no = () => { done(); rej(new Error('closed')) }
      dc.addEventListener('bufferedamountlow', ok); dc.addEventListener('close', no)
    })),
    onMessage: (cb) => dc.addEventListener('message', (e) => cb(e.data as string | ArrayBuffer)),
    onClose: (cb) => dc.addEventListener('close', () => cb()),
  }
}

export const rtcSupported = () => typeof RTCPeerConnection !== 'undefined'
const gathered = (pc: RTCPeerConnection, ms: number) => new Promise<void>((res) => {
  if (pc.iceGatheringState === 'complete') return res()
  const t = window.setTimeout(done, ms); function done() { window.clearTimeout(t); pc.removeEventListener('icegatheringstatechange', ch); res() }
  const ch = () => { if (pc.iceGatheringState === 'complete') done() }
  pc.addEventListener('icegatheringstatechange', ch)
})

/** One peer connection and its single data channel. States reported are the connection's real ones. */
export class Link {
  readonly pc: RTCPeerConnection; state: LinkState = 'new'; channel: Channel | null = null
  private states = new Set<(s: LinkState) => void>(); private opens = new Set<(c: Channel) => void>()
  private constructor(ice: IceConfig) {
    this.pc = new RTCPeerConnection({ iceServers: toIceServers(ice) })
    this.pc.addEventListener('connectionstatechange', () => {
      const s = this.pc.connectionState
      this.set(s === 'connected' ? 'connected' : s === 'disconnected' ? 'unstable' : s === 'failed' ? 'failed' : s === 'closed' ? 'closed' : 'connecting')
    })
  }
  private set(s: LinkState) { if (this.state === s) return; this.state = s; this.states.forEach((f) => f(s)) }
  onState(f: (s: LinkState) => void) { this.states.add(f); return () => this.states.delete(f) }
  onChannel(f: (c: Channel) => void) { this.opens.add(f); if (this.channel) f(this.channel) }
  private bind(dc: RTCDataChannel) {
    const open = () => { this.channel = wrap(dc); this.opens.forEach((f) => f(this.channel!)) }
    dc.readyState === 'open' ? open() : dc.addEventListener('open', open)
  }
  /** Sender side: makes the invitation. Gathering waits (briefly) so the code carries every route found. */
  static async offer(ice: IceConfig, wait = 4000): Promise<{ link: Link; sdp: string }> {
    const link = new Link(ice); link.set('connecting')
    link.bind(link.pc.createDataChannel('hobbay-share', { ordered: true }))
    await link.pc.setLocalDescription(await link.pc.createOffer()); await gathered(link.pc, wait)
    return { link, sdp: link.pc.localDescription!.sdp }
  }
  /** Receiver side: reads the invitation and makes the reply. */
  static async answer(offerSdp: string, ice: IceConfig, wait = 4000): Promise<{ link: Link; sdp: string }> {
    const link = new Link(ice); link.set('connecting')
    link.pc.addEventListener('datachannel', (e) => link.bind(e.channel))
    await link.pc.setRemoteDescription({ type: 'offer', sdp: offerSdp })
    await link.pc.setLocalDescription(await link.pc.createAnswer()); await gathered(link.pc, wait)
    return { link, sdp: link.pc.localDescription!.sdp }
  }
  async accept(answerSdp: string) { await this.pc.setRemoteDescription({ type: 'answer', sdp: answerSdp }) }
  close() { try { this.channel?.close() } catch { /* already closed */ } this.pc.close(); this.set('closed') }
}
export type { Invite }
