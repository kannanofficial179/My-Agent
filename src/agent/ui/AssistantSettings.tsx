import { useState } from 'react'
import { Bot, Globe, Trash2, Volume2, Zap } from 'lucide-react'
import { useApp } from '@/store/app'
import { SaveKey } from '@/components/SaveKey'
import { Action, Actions, Confirm, Input, NavRow, Section, Select, Status, Toggle, fieldClass } from '@/settings/kit'
import { saveSettings } from '@/settings/save'
import { providerHealth, testProvider } from '../llm'
import { getApiKey, setApiKey } from '../online'
import { sttSupported, ttsSupported } from '../voice'
import { useChat } from './chatStore'

const VOICES = [['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['fr-FR', 'Français'], ['de-DE', 'Deutsch'], ['es-ES', 'Español'], ['hi-IN', 'हिन्दी'], ['ta-IN', 'தமிழ்']].map(([value, label]) => ({ value, label }))

/** The provider receives your key, so the address has to be a real web address. */
export const urlProblem = (v: string) => {
  try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:' ? '' : 'Start the address with https://.' } catch { return 'Enter a full address, such as https://api.openai.com/v1.' }
}

export function AssistantSettings() {
  const s = useApp((x) => x.settings); const notify = useApp((x) => x.notify); const clear = useChat((c) => c.clearHistory)
  const [key, setKey] = useState(getApiKey()); const [confirm, setConfirm] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null)
  const speak = ttsSupported()
  return (
    <>
      <Section title="Conversation" icon={Bot} description="The assistant understands you with rules on this device, so it works fully offline.">
        <Toggle label="Keep conversation history" desc="Saved on this device and, when you are signed in, with your account’s backup. Files you add to a chat stay on this device. Turn off to chat without saving." checked={s.agentHistory} onChange={(agentHistory) => void saveSettings({ agentHistory })} />
        <Toggle label="Look in earlier chats" desc="Lets Bobo find a file or answer from an earlier chat when you ask about one. It always says which chat it used." checked={s.chatRecall} onChange={(chatRecall) => void saveSettings({ chatRecall })} />
        <NavRow to="/workflows" icon={Zap} label="Automations" desc="Things Bobo does on a schedule" />
        <Actions><Action variant="danger" icon={<Trash2 size={15} />} onRun={() => setConfirm(true)}>Delete assistant history…</Action></Actions>
      </Section>

      <Section title="Online features" icon={Globe} description="Off until you allow them. Your notes and tasks are never sent unless you allow that separately.">
        <Toggle label="Allow web search" desc="Lets the assistant look things up on Wikipedia when you ask. Only your search words are sent." checked={s.agentWebSearch} onChange={(agentWebSearch) => void saveSettings({ agentWebSearch })} />
        <Toggle label="Auto-fetch songs from YouTube" desc="Search YouTube and play without asking when a song isn’t saved. Needs your YouTube API key (Settings → Modules) and uses its daily quota." checked={!!s.agentAutoFetch} onChange={(agentAutoFetch) => void saveSettings({ agentAutoFetch })} />
        <Toggle label="Use an online AI provider" desc="Optional, OpenAI-compatible. The assistant never needs it." checked={s.agentOnlineEnabled} onChange={(agentOnlineEnabled) => void saveSettings({ agentOnlineEnabled })} />
        {s.agentOnlineEnabled && (
          <div className="set-in divide-y divide-line">
            <Input label="Provider URL" type="url" value={s.agentOnlineUrl} validate={urlProblem} onCommit={(agentOnlineUrl) => { setTest(null); void saveSettings({ agentOnlineUrl }) }} />
            <Input label="Model" value={s.agentOnlineModel} validate={(v) => (v ? '' : 'Name the model to use.')} onCommit={(agentOnlineModel) => { setTest(null); void saveSettings({ agentOnlineModel }) }} />
            <div className="space-y-3 py-3">
              <label className="block text-[14px] font-medium">API key<input type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); setApiKey(e.target.value); setTest(null) }} className={`${fieldClass} mt-1.5 font-normal`} /><span className="mt-1.5 block text-[12.5px] font-normal text-muted">Kept on this device; Save also stores it in your Google account. Never in backup files.</span></label>
              <SaveKey name="openai" />
              <div className="flex flex-wrap items-center gap-3">
                <Action busyLabel="Testing…" onRun={async () => { setTest(null); setTest(await testProvider()) }}>Test connection</Action>
                {test && <span role="status"><Status tone={test.ok ? 'good' : 'bad'}>{test.message}</Status></span>}
                {!test && providerHealth() && <Status tone={providerHealth()!.ok ? 'good' : 'bad'}>{`Last request ${providerHealth()!.ok ? 'worked' : 'failed'} at ${new Date(providerHealth()!.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}</Status>}
              </div>
            </div>
            <Toggle label="Let the provider read files in my chats" desc="When on, text from the files you add to a chat is sent with your questions in that chat. When off, Bobo reads them on this device only." checked={s.agentShareFiles} onChange={(agentShareFiles) => void saveSettings({ agentShareFiles })} />
            <Toggle label="Let the provider see my notes and tasks" desc="Even when on, nothing is sent unless you ask a question that needs it." checked={s.agentShareData} onChange={(agentShareData) => void saveSettings({ agentShareData })} />
          </div>
        )}
      </Section>

      <Section title="Voice replies" icon={Volume2}>
        <Toggle label="Speak replies aloud" desc={speak ? 'Uses your device’s voice.' : 'Not supported in this browser.'} disabled={!speak} checked={s.agentSpeak && speak} onChange={(agentSpeak) => void saveSettings({ agentSpeak })} />
        <Select label="Voice language" value={s.agentLang} options={VOICES} onChange={(agentLang) => void saveSettings({ agentLang })}
          desc={sttSupported() ? 'The microphone is used only while you hold it on. Your browser’s speech service may process the audio.' : 'Voice input isn’t supported in this browser.'} />
      </Section>

      <Confirm open={confirm} title="Delete assistant history?" confirmLabel="Delete history" onClose={() => setConfirm(false)}
        onConfirm={async () => { await clear(); notify({ title: 'Assistant history deleted', kind: 'success' }) }}>
        Every saved conversation with the assistant is deleted from this device. This can’t be undone. What Bobo remembers about you (Settings → Memory), your notes and your tasks are kept.
      </Confirm>
    </>
  )
}
