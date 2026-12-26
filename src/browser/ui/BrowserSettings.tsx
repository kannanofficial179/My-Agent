import { useEffect, useState } from 'react'
import { Activity, Bot, Database, Globe, ShieldAlert, ShieldCheck } from 'lucide-react'
import { askToLearn, forgetBrowsing, loadLearning, stopLearning, useLearning } from '@/adaptive/store'
import { llmEnabled } from '@/agent/llm'
import { Button } from '@/components/ui'
import { Action, Actions, Confirm, Input, Row, Section, Select, Status, Toggle } from '@/settings/kit'
import { track } from '@/settings/save'
import { canLive, forgetSites, turnOff, useLive } from '../live/client'
import { provider } from '../provider'
import { disableBobo, loadSafety, pauseAnalysis, resumeBobo, useSafety } from '../safety'
import { aliveLimit, cacheSizes, clear, loadBrowser, setPrefs, useBrowser } from '../store'
import type { Prefs } from '../types'
import { SEARCH, parseInput, safeAddress } from '../url'
import { EmergencyButton } from './EmergencyButton'
import { canBeTemporary } from './FrameSurface'

const address = (v: string) => { const p = parseInput(v); return p && 'url' in p ? safeAddress(p.url) : { reason: 'Type a web address, such as wikipedia.org.' } }
type What = Parameters<typeof clear>[0] | 'learned' | 'sites'
const CLEAR: Record<What, { title: string; body: string }> = {
  history: { title: 'Clear browsing history?', body: 'The list of pages you opened is removed. Bookmarks stay.' }, cache: { title: 'Clear the cache?', body: 'Page texts and search results held for this visit are dropped.' }, bookmark: { title: 'Delete all bookmarks?', body: 'This cannot be undone.' }, reading: { title: 'Delete your reading list?', body: 'This cannot be undone.' },
  sites: { title: 'Sign out everywhere in the live browser?', body: 'All cookies and sign-ins of the live browser are removed and its pages are closed. Your everyday Chrome is not touched.' },
  learned: { title: 'Delete what Bobo learned from your browsing?', body: 'Every browsing observation, preference and saved method is removed. What it learned from chess stays.' }, all: { title: 'Clear all browser data?', body: 'History, bookmarks, reading list, open tabs, cache, browser settings and everything learned from your browsing are removed. Cookies that websites keep belong to your browser app and are cleared there.' },
}
export function BrowserSettings() {
  const { prefs: p, loaded, bookmarks, history, reading, tabs, alive } = useBrowser(), s = useSafety(), learned = useLearning((l) => l.observations.filter((o) => o.source === 'browser').length)
  const [what, setWhat] = useState<What | null>(null), [test, setTest] = useState<string | null>(null), sizes = cacheSizes(), live = useLive((l) => l.state === 'on')
  useEffect(() => { void loadBrowser(); void loadSafety(); void loadLearning() }, [])
  const put = (x: Partial<Prefs>) => void track(() => setPrefs(x)), signedOut = canBeTemporary()
  if (!loaded) return null
  return (
    <div className="space-y-7" data-testid="browser-settings">
      <Section title="Stop Bobo" icon={ShieldAlert} description="These work at once, with or without an AI provider, and never close the pages you have open.">
        <Row label="Bobo in the browser" desc={s.bobo === 'ready' ? 'Acts only when you ask.' : s.bobo === 'stopped' ? 'Stopped. It does nothing until you resume it.' : 'Switched off. The browser still works for you.'}><Status tone={s.bobo === 'ready' ? 'good' : 'warn'}>{s.bobo === 'ready' ? 'Ready' : s.bobo === 'stopped' ? 'Stopped' : 'Off'}</Status></Row>
        <Actions>{s.bobo === 'ready' ? <><EmergencyButton /><Button variant="danger" className="set-btn" onClick={disableBobo}>Disable and disconnect</Button></> : <Button variant="gold" className="set-btn" onClick={resumeBobo}>{s.bobo === 'stopped' ? 'Resume Bobo' : 'Turn Bobo on again'}</Button>}</Actions>
        <Toggle label="Pause page analysis" desc="Bobo can still open pages, but does not read them." checked={s.analysisPaused} onChange={pauseAnalysis} />
      </Section>
      <Section title="Browsing" icon={Globe}>
        <Select label="Search with" desc="Bing and Google show their own results page inside Hobbay. Bobo can’t read those, so its searches use a short list." value={p.search} options={SEARCH} onChange={(search) => put({ search })} />
        <Input label="Homepage" value={p.homepage} placeholder="Hobbay’s start page" validate={(v) => { if (!v) return ''; const a = address(v); return 'reason' in a ? a.reason : '' }} onCommit={(v) => { const a = v ? address(v) : { url: '' }; if ('url' in a) put({ homepage: a.url }) }} hint="Leave empty for Hobbay’s start page." />
        <Select label="When the browser opens" value={p.startup} options={[{ value: 'restore', label: 'Open my last tabs' }, { value: 'home', label: 'Start page' }, { value: 'homepage', label: 'My homepage' }]} onChange={(startup) => put({ startup })} />
        <Select label="Pages kept in memory" desc={`Other tabs rest and load again when you return to them. Right now: up to ${aliveLimit()}.`} value={p.saver} options={[{ value: 'save', label: 'One, saves the most' }, { value: 'balanced', label: 'Balanced' }, { value: 'more', label: 'Up to four' }]} onChange={(saver) => put({ saver })} />
      </Section>
      <Section title="Bobo and your pages" icon={Bot} footer={`To read a page, Hobbay’s server fetches the public address. It has none of your sign-ins. ${llmEnabled() ? 'The text is then sent to the AI provider you set up.' : 'The text is worked on here on your device, because no AI provider is set up.'} Bobo can’t see inside a website’s frame, press its buttons or fill in its forms.${live ? ' In the live browser it can, and it asks before buying, booking, sending or deleting.' : ''}`}>
        {canLive() && <Row label="Live browser on this computer" desc={live ? 'On. Websites open in a real browser, and Bobo can use them for you.' : 'Off. Turn it on with the screen button in the browser’s toolbar.'}>{live ? <Button size="sm" onClick={() => turnOff()}>Turn off</Button> : <Status tone="muted">Off</Status>}</Row>}
        <Select label="Page analysis" desc="Only ever after you ask for something." value={p.analysis} options={[{ value: 'ask', label: 'Ask for each site' }, { value: 'allow', label: 'Allow' }, { value: 'off', label: 'Off' }]} onChange={(analysis) => put({ analysis })} />
        <Toggle label="Learn my browsing" desc="Bobo notes which topics hold your attention, while the browser is on screen. Review it in Settings → Memory." checked={p.learn} onChange={(on) => { if (on) askToLearn('browser'); else void stopLearning() }} />
      </Section>
      <Section title="Privacy and site permissions" icon={ShieldCheck} footer="Websites here can’t use your camera, microphone or location through Hobbay. Cookies and site data are stored by your browser app, which also decides about other sites’ cookies; Hobbay can’t list or delete them.">
        <Toggle label="Keep history" checked={p.history} onChange={(v) => put({ history: v })} />
        <Toggle label="Check sites before opening" desc="Hobbay’s server looks up whether a site can be shown here. It receives the site and path, never what follows a “?”." checked={p.precheck} onChange={(precheck) => put({ precheck })} />
        <Toggle label="Keep sites signed out" desc={signedOut ? 'Pages open without your cookies, and what they store is dropped with the tab.' : 'This browser does not offer it.'} checked={signedOut && p.temporary} disabled={!signedOut} onChange={(temporary) => put({ temporary })} />
        <Toggle label="Allow new windows" desc="Links that ask for a new window open in your system browser." checked={p.popups} onChange={(popups) => put({ popups })} />
        <Toggle label="Allow downloads" desc="Files are saved by your browser app, in its usual folder. Hobbay does not see them." checked={p.downloads} onChange={(downloads) => put({ downloads })} />
      </Section>
      <Section title="Browsing data" icon={Database} footer="Kept on this device, separately for each account, and never copied to the cloud. Addresses are saved without tokens or codes.">
        <Row label="History" desc={`${history.length} page${history.length === 1 ? '' : 's'}`}><Button size="sm" onClick={() => setWhat('history')} disabled={!history.length}>Clear</Button></Row>
        <Row label="Bookmarks" desc={`${bookmarks.length} saved`}><Button size="sm" onClick={() => setWhat('bookmark')} disabled={!bookmarks.length}>Delete</Button></Row>
        <Row label="Reading list" desc={`${reading.length} saved`}><Button size="sm" onClick={() => setWhat('reading')} disabled={!reading.length}>Delete</Button></Row>
        {live && <Row label="Live browser sign-ins" desc="Cookies and sites you are signed in to there."><Button size="sm" onClick={() => setWhat('sites')}>Clear</Button></Row>}
        <Row label="Cache" desc="Page texts and results from this visit. Emptied when Hobbay closes."><Button size="sm" onClick={() => setWhat('cache')}>Clear</Button></Row>
        <Row label="Learned from browsing" desc={`${learned} observation${learned === 1 ? '' : 's'}`}><Button size="sm" onClick={() => setWhat('learned')}>Delete</Button></Row>
        <Actions><Button variant="danger" className="set-btn" onClick={() => setWhat('all')}>Clear all browser data</Button></Actions>
      </Section>
      <Section title="Diagnostics" icon={Activity} footer="Browsers don’t tell apps how much memory each page uses, so no figure is shown.">
        <Row label="How pages are shown" desc={provider().name} /><Row label="Tabs" desc={`${tabs.length} open, ${alive.length} loaded now, ${sizes.pages} page texts and ${sizes.searches} searches cached`} />
        <Row label="Hobbay’s server" desc={test ?? 'Needed for search, reading view and the check before opening.'}><Action onRun={async () => { const t = performance.now(), ac = new AbortController(), stop = setTimeout(() => ac.abort(), 12_000); try { const v = await provider().check('https://example.com/', ac.signal); setTest(v.frame === 'unknown' ? 'No useful answer. Sites still open, but search and the reading view may not work.' : `Working. Answered in ${Math.round(performance.now() - t)} ms.`) } catch (e) { setTest(e instanceof Error && !ac.signal.aborted ? e.message : 'No answer within 12 seconds.') } finally { clearTimeout(stop) } }}>Test</Action></Row>
      </Section>
      <Confirm open={!!what} title={what ? CLEAR[what].title : ''} confirmLabel={what === 'all' || what === 'history' || what === 'cache' || what === 'sites' ? 'Clear' : 'Delete'} onClose={() => setWhat(null)} onConfirm={async () => { if (what === 'learned' || what === 'all') await forgetBrowsing(); if ((what === 'sites' || what === 'all') && live) await forgetSites(); if (what && what !== 'learned' && what !== 'sites') await clear(what) }}>{what ? CLEAR[what].body : ''}</Confirm>
    </div>
  )
}
