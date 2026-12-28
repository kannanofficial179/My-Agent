/**
 * Sound for videos whose sound the browser can't decode. Chrome plays a film with Dolby sound (AC-3, E-AC-3) as a silent picture and reports no error.
 * Here that sound is decoded in the page and played in step with the video. The decoder is large, so it is fetched only when a video really came out silent.
 */
import { UrlSource, BlobSource, Input, ALL_FORMATS, AudioBufferSink, type InputAudioTrack } from 'mediabunny'

export type Found = { kind: 'none' } | { kind: 'unsupported'; name: string } | { kind: 'fine' } | { kind: 'ours'; track: InputAudioTrack }
const NAMES: [RegExp, string][] = [[/dts|dca/i, 'DTS'], [/mlp|truehd/i, 'Dolby TrueHD'], [/ac-?4/i, 'Dolby AC-4'], [/alac/i, 'Apple Lossless']]
export const nameOf = (id: unknown) => NAMES.find(([r]) => r.test(String(id ?? '')))?.[1] ?? ''

export async function look(input: Input): Promise<Found> {
  const all = await input.getAudioTracks(); if (!all.length) return { kind: 'none' }
  const track = (await input.getPrimaryAudioTrack()) ?? all[0], codec = await track.getCodec()
  if (codec === 'ac3' || codec === 'eac3') { (await import('@mediabunny/ac3')).registerAc3Decoder(); if (await track.canDecode()) return { kind: 'ours', track } }
  else if (codec && (await track.canDecode())) return { kind: 'fine' }
  return { kind: 'unsupported', name: nameOf(await track.getInternalCodecId()) }
}
export const openVideo = (from: Blob | string) => new Input({ formats: ALL_FORMATS, source: typeof from === 'string' ? new UrlSource(from) : new BlobSource(from) })

export interface Sound { volume(v: number, muted: boolean): void; stop(): void }
const AHEAD = 1.5, DRIFT = 0.09, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Plays the track beside the video until stopped: it pauses, jumps and changes speed when the video does. `failed` is called once if the sound can't be read any further. */
export async function follow(el: HTMLVideoElement, track: InputAudioTrack, failed: () => void): Promise<Sound> {
  const ctx = new AudioContext({ sampleRate: await track.getSampleRate() }), gain = ctx.createGain(), sink = new AudioBufferSink(track); gain.connect(ctx.destination)
  let turn = 0, nodes = new Set<AudioBufferSourceNode>(), base = 0, sounding = false, over = false
  /** Where the sound being heard now is in the video. */
  const heard = () => (ctx.currentTime - (ctx.outputLatency || 0) - base) * el.playbackRate
  const hush = () => { turn++; sounding = false; for (const n of nodes) { n.onended = null; try { n.stop() } catch { /* not started */ } n.disconnect() } nodes = new Set() }
  const begin = async () => {
    hush(); if (over || el.paused || el.seeking || el.readyState < 3) return
    const my = turn, rate = el.playbackRate
    try {
      if (ctx.state !== 'running') await ctx.resume()
      for await (const { buffer, timestamp, duration } of sink.buffers(Math.max(0, el.currentTime))) {
        if (my !== turn) return
        // the video went on while the first piece was being decoded, so the clocks are set together only now
        if (!sounding) { base = ctx.currentTime - (ctx.outputLatency || 0) - el.currentTime / rate; sounding = true }
        const at = base + timestamp / rate, late = ctx.currentTime - at; if (late * rate >= duration) continue
        const n = ctx.createBufferSource(); n.buffer = buffer; n.playbackRate.value = rate; n.connect(gain); nodes.add(n); n.onended = () => nodes.delete(n)
        if (late > 0) n.start(ctx.currentTime, late * rate); else n.start(at)
        while (my === turn && timestamp - el.currentTime > AHEAD * rate) await wait(120)
        if (my !== turn) return
      }
    } catch (e) { if (my === turn && !over) { console.warn('[video sound]', e); hush(); failed() } }
  }
  const go = () => void begin(), check = setInterval(() => { if (sounding && !el.paused && Math.abs(heard() - el.currentTime) > DRIFT * Math.max(1, el.playbackRate)) go() }, 700)
  const on: [string, () => void][] = [['playing', go], ['seeked', go], ['ratechange', go], ['pause', hush], ['seeking', hush], ['waiting', hush], ['ended', hush], ['emptied', hush]]
  for (const [e, f] of on) el.addEventListener(e, f)
  go()
  return {
    volume(v, muted) { gain.gain.value = muted ? 0 : v },
    stop() { over = true; hush(); clearInterval(check); for (const [e, f] of on) el.removeEventListener(e, f); void ctx.close().catch(() => undefined) },
  }
}
