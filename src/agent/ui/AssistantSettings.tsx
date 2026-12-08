import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bot, Trash2, Zap } from 'lucide-react'
import { Button, Card } from '@/components/ui'
import { useApp } from '@/store/app'
import { SaveKey } from '@/components/SaveKey'
import { testProvider } from '../llm'
import { getApiKey, setApiKey } from '../online'
import { sttSupported, ttsSupported } from '../voice'
import { useChat } from './chatStore'

function Row({ label, desc, checked, onChange }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2.5">
      <span><span className="text-sm">{label}</span>{desc && <span className="block text-xs text-muted">{desc}</span>}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="relative h-6 w-11 shrink-0 rounded-full bg-surface-3 transition peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
    </label>
  )
}

export function AssistantSettings() {
  const { settings: s, patchSettings, notify } = useApp(); const clear = useChat((c) => c.clearHistory)
  const [key, setKey] = useState(getApiKey()); const [confirm, setConfirm] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; message: string } | 'busy' | null>(null)
  return (
    <Card className="divide-y divide-line">
      <div className="flex items-center gap-2 pb-3"><Bot size={20} className="text-accent" /><h2 className="text-xl font-semibold">Assistant &amp; automations</h2></div>
      <p className="py-3 text-sm text-muted">The assistant understands you with rules on this device, so it works fully offline. Online features below are off until you allow them, and your notes and tasks are never sent anywhere unless you explicitly allow that.</p>
      <Row label="Keep conversation history" desc="Saved only on this device. Turn off to chat without saving." checked={s.agentHistory} onChange={(v) => void patchSettings({ agentHistory: v })} />
      <div className="py-3"><div className="flex flex-wrap items-center gap-2">
        {!confirm ? <Button variant="danger" onClick={() => setConfirm(true)} icon={<Trash2 size={15} />}>Delete assistant history…</Button> : <><span className="text-sm">Delete all conversations and what I remember?</span><Button variant="danger" onClick={async () => { await clear(); setConfirm(false); notify({ title: 'Assistant history deleted', kind: 'success' }) }}>Yes, delete</Button><Button onClick={() => setConfirm(false)}>Keep</Button></>}
        <Link to="/workflows" className="ml-auto"><Button icon={<Zap size={15} />}>Open automations</Button></Link></div></div>
      <Row label="Allow web search" desc="Lets the assistant look things up on Wikipedia when you ask. Only your search words are sent — never notes, tasks or reminders." checked={s.agentWebSearch} onChange={(v) => void patchSettings({ agentWebSearch: v })} />
      <Row label="Auto-fetch songs from YouTube" desc="When a song or playlist isn’t saved, the assistant searches YouTube and plays it without asking. Off: it asks you first. Needs your YouTube API key (Settings → Modules) and uses its daily quota." checked={!!s.agentAutoFetch} onChange={(v) => void patchSettings({ agentAutoFetch: v })} />
      <Row label="Use an online AI provider" desc="Optional, OpenAI-compatible. Off by default. The assistant never needs it." checked={s.agentOnlineEnabled} onChange={(v) => void patchSettings({ agentOnlineEnabled: v })} />
      {s.agentOnlineEnabled && (
        <div className="space-y-3 py-3">
          <label className="block text-sm">Provider URL<input value={s.agentOnlineUrl} onChange={(e) => void patchSettings({ agentOnlineUrl: e.target.value })} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm" /></label>
          <label className="block text-sm">Model<input value={s.agentOnlineModel} onChange={(e) => void patchSettings({ agentOnlineModel: e.target.value })} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm" /></label>
          <label className="block text-sm">API key<input type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); setApiKey(e.target.value); setTest(null) }} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm" /><span className="mt-1 block text-xs text-muted">Kept on this device; Save also stores it in your Google account. Never in backup files.</span></label>
          <SaveKey name="openai" />
          <div className="flex flex-wrap items-center gap-3"><Button disabled={test === 'busy'} onClick={async () => { setTest('busy'); setTest(await testProvider()) }}>{test === 'busy' ? 'Testing…' : 'Test connection'}</Button>{test && test !== 'busy' && <span role="status" className={test.ok ? 'text-sm text-accent' : 'text-sm text-[#c4808f]'}>{test.message}</span>}</div>
          <Row label="Let the provider see my notes and tasks" desc="Off by default. Even when on, nothing is sent unless you ask a question that needs it." checked={s.agentShareData} onChange={(v) => void patchSettings({ agentShareData: v })} />
        </div>
      )}
      <Row label="Speak replies aloud" desc={ttsSupported() ? 'Uses your device’s voice.' : 'Not supported in this browser.'} checked={s.agentSpeak && ttsSupported()} onChange={(v) => void patchSettings({ agentSpeak: v })} />
      <div className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">Voice language<span className="block text-xs text-muted">{sttSupported() ? 'The microphone is used only while you hold it on. Your browser’s speech service may process the audio.' : 'Voice input isn’t supported in this browser.'}</span></span>
        <select value={s.agentLang} onChange={(e) => void patchSettings({ agentLang: e.target.value })} aria-label="Voice language" className="rounded-xl border border-line bg-bg px-3 py-2 text-sm">{[['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['fr-FR', 'Français'], ['de-DE', 'Deutsch'], ['es-ES', 'Español'], ['hi-IN', 'हिन्दी'], ['ta-IN', 'தமிழ்']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
    </Card>
  )
}
