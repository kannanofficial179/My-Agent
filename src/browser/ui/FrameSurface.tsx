/** A website in a frame. It is the site itself, running under the browser's own rules: Hobbay cannot look inside, and the site cannot reach Hobbay. */
import { useEffect, useRef, useState } from 'react'
import { fitOf } from '../store'
import type { SurfaceProps } from '../types'
import { frameSrc, hostOf } from '../url'

/** Whether this browser can load a page without its cookies. */
export const canBeTemporary = () => typeof HTMLIFrameElement !== 'undefined' && 'credentialless' in HTMLIFrameElement.prototype
export default function FrameSurface({ tab, url, hidden, prefs, onLoad }: SurfaceProps) {
  const sandbox = ['allow-scripts', 'allow-same-origin', 'allow-forms', 'allow-presentation', ...(prefs.popups ? ['allow-popups', 'allow-popups-to-escape-sandbox'] : []), ...(prefs.downloads ? ['allow-downloads'] : [])].join(' ')
  const ref = useRef<HTMLIFrameElement>(null), a = tab.anchor
  // replace(), so phone Back is not filled with sections
  useEffect(() => { if (a) try { ref.current?.contentWindow?.location.replace(`${a.url}#${a.id}`) } catch { /* the frame went away */ } }, [a])
  const box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 }), want = fitOf(tab)
  useEffect(() => { const el = box.current; if (!el || !want || hidden) return; const read = () => setSize({ w: el.clientWidth, h: el.clientHeight }); read(); const o = new ResizeObserver(read); o.observe(el); return () => o.disconnect() }, [want, hidden])
  const k = want && size.w && size.w < want ? size.w / want : 1, tall = tab.long ?? size.h
  return (
    <div ref={box} hidden={hidden} data-browser-frame-scroll={hidden ? undefined : ''} className={`absolute inset-0 bg-white ${tab.long ? 'overflow-auto' : 'overflow-hidden'}`}>
      <div className="w-full overflow-hidden" style={{ height: tab.long ?? '100%' }}>
      <iframe ref={ref} key={`${tab.id}:${tab.load}`} data-testid="browser-frame" title={`${tab.entries[tab.at].title} (${hostOf(url)})`} sandbox={sandbox} referrerPolicy="strict-origin-when-cross-origin"
      allow="fullscreen; encrypted-media; picture-in-picture; autoplay" {...(prefs.temporary && canBeTemporary() ? { credentialless: '' } : {})} src={frameSrc(url).src} onLoad={onLoad} className="block border-0 bg-white" style={k < 1 ? { width: want, height: tall / k, transform: `scale(${k})`, transformOrigin: '0 0' } : { width: '100%', height: '100%' }} />
      </div>
    </div>
  )
}
