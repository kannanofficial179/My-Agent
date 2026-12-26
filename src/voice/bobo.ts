import { create } from 'zustand'
import type { KaldiRecognizer, Model } from 'vosk-browser'
import { speak, startListening, stopListening, stopSpeaking, sttSupported, watchMic } from '@/agent/voice'
import { useChat } from '@/agent/ui/chatStore'
import { usePlayer } from '@/music/player'
import { useApp } from '@/store/app'
import { isStop, judge } from './wake'

/**
 * "Bobo", the hands-free wake word. Detection runs on this device and only while the app is on screen: a web app cannot
 * listen with the screen locked or in the background, and it releases the microphone then.
 */
export type Phase = 'off' | 'loading' | 'waiting' | 'listening' | 'working' | 'speaking' | 'hidden' | 'error'
export interface BoboPrefs { enabled: boolean; speak: boolean; conversation: boolean; timeoutSec: number; engine: 'device' | 'browser' }

const KEY = 'gm-bobo'                     // per device on purpose: switching the microphone on never syncs to another phone
const DEFAULTS: BoboPrefs = { enabled: false, speak: true, conversation: false, timeoutSec: 8, engine: 'device' }
const load = (): BoboPrefs => { try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<BoboPrefs>) } } catch { return DEFAULTS } }

export const useBobo = create<{ prefs: BoboPrefs; phase: Phase; heard: string; reply: string; error: string }>(() => ({ prefs: load(), phase: 'off', heard: '', reply: '', error: '' }))
const set = useBobo.setState
const get = useBobo.getState

export function setPrefs(p: Partial<BoboPrefs>) {
  const prefs = { ...get().prefs, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* private mode */ }
  set({ prefs })
  if (p.enabled === true) void startBobo()
  if (p.enabled === false) stopBobo()
}

let model: Promise<Model> | null = null
function loadModel(): Promise<Model> {
  return (model ??= (async () => {
    const { createModel } = await import('vosk-browser')
    const url = new URL(`${import.meta.env.BASE_URL}voice/model-en-in.tar.gz`, window.location.href).href
    let t: ReturnType<typeof setTimeout> | undefined
    const slow = new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('The speech model didn’t load. It needs the internet the first time.')), 180_000) })
    try { return await Promise.race([createModel(url, -1), slow]) } finally { clearTimeout(t) }
  })().catch((e: unknown) => { model = null; throw e }))
}

let mic: { stream: MediaStream; ctx: AudioContext; node: ScriptProcessorNode; full: KaldiRecognizer; name: KaldiRecognizer } | null = null
let generation = 0
let loudness = 0
/** How loud the microphone is right now, 0 to 1. Zero whenever it isn't open. */
export const micLevel = () => (mic ? loudness : 0)
let heardNameAt = 0
let timer: ReturnType<typeof setTimeout> | undefined
let ducked = false
let turn = 0                              // a newer command or listening session makes an older reply's follow-up void
let borrowed = false                     // the browser recogniser has the microphone

const duck = (on: boolean) => { if (on === ducked) return; ducked = on; usePlayer.getState().setGain(on ? 0.15 : 1) }

function chime() {
  try {
    const ctx = mic?.ctx; if (!ctx) return
    const o = ctx.createOscillator(); const g = ctx.createGain(); const at = ctx.currentTime
    o.frequency.setValueAtTime(660, at); o.frequency.setValueAtTime(990, at + 0.09)
    g.gain.setValueAtTime(0.08, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.24)
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.25)
  } catch { /* sound is optional */ }
}

function release() {
  if (!mic) return
  const m = mic; mic = null; loudness = 0
  m.node.onaudioprocess = null; m.node.disconnect(); m.stream.getTracks().forEach((t) => t.stop())
  m.full.remove(); m.name.remove(); void m.ctx.close().catch(() => {})
}

const problem = (e: unknown) => {
  const n = (e as { name?: string })?.name
  return n === 'NotAllowedError' || n === 'SecurityError' ? 'Microphone permission is blocked. Allow it in the browser’s site settings, then switch Bobo on again.'
    : n === 'NotFoundError' ? 'No microphone was found.' : e instanceof Error ? e.message : 'Bobo could not start.'
}
function failed(message: string) { release(); clearTimeout(timer); duck(false); set({ phase: 'error', error: message }) }

export async function startBobo() {
  if (!get().prefs.enabled || mic) return
  if (document.hidden) { set({ phase: 'hidden' }); return }
  const mine = ++generation
  set({ phase: 'loading', error: '', heard: '', reply: '' })
  let stream: MediaStream | undefined
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t give the app a microphone.')
    // Ask for the microphone first, so a refusal is reported before any download.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
    const m = await loadModel()
    if (mine !== generation) { stream.getTracks().forEach((t) => t.stop()); return }
    const ctx = new AudioContext()
    const full = new m.KaldiRecognizer(ctx.sampleRate)
    const name = new m.KaldiRecognizer(ctx.sampleRate, JSON.stringify(['bobo', '[unk]']))
    full.on('partialresult', (r) => { const p = (r as { result: { partial: string } }).result.partial; if (p && get().phase === 'listening') set({ heard: p }) })
    full.on('result', (r) => { const text = (r as { result: { text: string } }).result.text; if (text) setTimeout(() => { if (mine === generation) void onSentence(text) }, 350) })   // lets the name recogniser answer first
    name.on('result', (r) => { if ((r as { result: { text: string } }).result.text.split(' ').every((w) => w === 'bobo')) heardNameAt = Date.now() })
    const node = ctx.createScriptProcessor(4096, 1, 1)
    node.onaudioprocess = (e) => { const d = e.inputBuffer.getChannelData(0); if (get().phase === 'listening') { let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * d[i]; loudness = Math.min(1, Math.sqrt(sum / (d.length / 4)) * 6) }; full.acceptWaveformFloat(d.slice(), ctx.sampleRate); name.acceptWaveformFloat(d.slice(), ctx.sampleRate) }
    ctx.createMediaStreamSource(stream).connect(node); node.connect(ctx.destination)
    stream.getAudioTracks()[0].onended = () => failed('The microphone was taken away (permission removed or device unplugged).')
    mic = { stream, ctx, node, full, name }
    if (ctx.state === 'suspended') window.addEventListener('pointerdown', () => void mic?.ctx.resume(), { once: true })   // browsers wait for a tap after a fresh start
    if (get().phase === 'loading') set({ phase: 'waiting' })
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop())
    if (mine === generation) failed(problem(e))
  }
}

export function stopBobo() {
  generation++; clearTimeout(timer); release(); stopSpeaking(); if (borrowed) { borrowed = false; stopListening() } duck(false)
  set({ phase: 'off', heard: '', reply: '', error: '' })
}

function rest() { clearTimeout(timer); duck(false); if (get().prefs.enabled && get().phase !== 'off') set({ phase: mic ? 'waiting' : 'hidden', heard: '' }) }

function listenForCommand() {
  turn++
  clearTimeout(timer); duck(true); set({ phase: 'listening', heard: '' }); chime()
  timer = setTimeout(() => { if (borrowed) stopListening(); rest() }, get().prefs.timeoutSec * 1000)
  if (get().prefs.engine === 'browser' && sttSupported() && navigator.onLine) {
    // For Tamil and Thanglish: one command goes to the browser's speech service, only after "Bobo" was heard here.
    setTimeout(() => {
      if (get().phase !== 'listening') return
      release(); borrowed = true
      startListening({ lang: useApp.getState().settings.agentLang, onText: (t, final) => { set({ heard: t }); if (final) void run(t) }, onEnd: () => { borrowed = false; if (get().phase === 'listening') rest(); void startBobo() }, onError: (m) => set({ reply: m }) })
    }, 300)
  }
}

export async function onSentence(text: string) {
  const heardName = Date.now() - heardNameAt < 4000; heardNameAt = 0
  const phase = get().phase
  const woke = judge(text, heardName)
  if (phase === 'waiting' || phase === 'speaking') {
    if (woke === null) return                       // not for us: dropped, never stored
    stopSpeaking(); set({ reply: '' })
    if (isStop(woke)) return rest()
    if (woke) { chime(); return run(woke) }
    return listenForCommand()
  }
  if (phase === 'listening' && !borrowed) {
    const command = woke ?? text
    if (command) await run(command)
  }
}

/** Hands a spoken request to Bobo's one conversation, without opening the chat. */
export async function tellBobo(command: string) {
  const chat = useChat.getState(); const view = chat.view
  if (!chat.conversationId) { await chat.open(); useChat.getState().setView(view) }
  return useChat.getState().send(command, 'voice')
}
/** A button instead of the wake word. False when hands-free listening isn't running, so the caller has to listen itself. */
export function listenNow(): boolean {
  if (!get().prefs.enabled || !mic || get().phase === 'working') return false
  stopSpeaking(); set({ reply: '' }); if (get().phase === 'listening') rest(); else listenForCommand(); return true
}

async function run(command: string) {
  clearTimeout(timer)
  if (isStop(command)) return rest()
  const mine = generation; const my = ++turn
  set({ phase: 'working', heard: command, reply: '' }); duck(false)
  const r = await tellBobo(command)
  if (mine !== generation) return
  if (!r) return rest()
  set({ reply: r.text })
  const again = () => {
    if (mine !== generation || my !== turn) return
    if (r.pendingConfirm || /\?\s*$/.test(r.text.trim()) || get().prefs.conversation) listenForCommand(); else rest()
  }
  if (!get().prefs.speak) { again(); return }
  set({ phase: 'speaking' })
  speak(r.text.split('\n').slice(0, 3).join(' '), useApp.getState().settings.agentLang, again)
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!get().prefs.enabled) return
    if (document.hidden) { generation++; release(); clearTimeout(timer); stopSpeaking(); duck(false); set({ phase: 'hidden' }) }
    else void startBobo()
  })
  // The assistant's own mic button borrows the microphone; hand it over and take it back afterwards.
  watchMic((busy) => { if (borrowed || !get().prefs.enabled) return; if (busy) { generation++; release(); set({ phase: 'hidden' }) } else void startBobo() })
}
