import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '@/store/app'
import { usePlayer } from '@/music/player'
import { speak, startListening, stopListening, stopSpeaking, sttSupported } from '@/agent/voice'
import { BoboOrb } from '@/agent/ui/BoboOrb'
import { listenNow, tellBobo, useBobo } from '@/voice/bobo'

/** One request to Bobo per press. The microphone opens on the press and closes after the sentence; it is never open otherwise. */
export function Talk() {
  const [phase, setPhase] = useState<'idle' | 'listening' | 'working' | 'said'>('idle'), [text, setText] = useState(''), turn = useRef(0), hold = useRef<ReturnType<typeof setTimeout>>(undefined), hands = useBobo((s) => s.phase === 'listening')
  const quiet = useCallback(() => { usePlayer.getState().setGain(1) }, [])
  const show = (t: string) => { quiet(); setText(t); setPhase('said'); clearTimeout(hold.current); hold.current = setTimeout(() => setPhase('idle'), 7000) }
  const live = useRef(false); live.current = phase === 'listening'
  useEffect(() => () => { turn.current++; clearTimeout(hold.current); if (live.current) { stopListening(); quiet() } }, [quiet])
  const press = () => {
    if (listenNow()) return                                                    // hands-free Bobo is running: it has the microphone and its own sign on screen
    if (phase === 'working') return
    const my = ++turn.current; clearTimeout(hold.current); stopSpeaking()
    if (phase === 'listening') { stopListening(); quiet(); setPhase('idle'); return }
    if (!sttSupported()) { show('This browser can’t listen. Try Chrome, or switch on “Listen for Bobo” in the Assistant settings before you drive.'); return }
    let heard = false; setText(''); setPhase('listening'); usePlayer.getState().setGain(0.15)
    startListening({
      lang: useApp.getState().settings.agentLang,
      onText: (t, final) => {
        if (my !== turn.current) return
        setText(t); if (!final || !t || heard) return
        heard = true; quiet(); setPhase('working')
        tellBobo(t).then((r) => { if (my !== turn.current) return; if (!r) { show('Bobo is still busy. Try again in a moment.'); return } show(r.text); if (useBobo.getState().prefs.speak) speak(r.text.split('\n').slice(0, 3).join(' '), useApp.getState().settings.agentLang) }, () => { if (my === turn.current) show('That didn’t work. Please try again.') })
      },
      onEnd: () => { if (my === turn.current && !heard) { quiet(); setPhase((x) => (x === 'listening' ? 'idle' : x)) } },
      onError: (e) => { if (my === turn.current) show(e) },
    })
  }
  return <>
    <button className="dash-round dash-bobo" onClick={press} aria-pressed={phase === 'listening' || hands} aria-label={phase === 'listening' ? 'Stop listening' : 'Talk to Bobo'}><BoboOrb state={phase === 'listening' ? 'listening' : phase === 'working' ? 'executing' : 'idle'} size={36} /></button>
    {phase !== 'idle' && <p role="status" className="dash-said" data-testid="dash-said">{phase === 'listening' ? text || 'Listening…' : phase === 'working' ? `“${text}”` : text}</p>}
  </>
}
