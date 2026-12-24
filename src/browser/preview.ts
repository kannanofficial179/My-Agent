/**
 * Chrome's phone preview (the device toolbar in DevTools) has a fault: a website in a frame is given its size divided by the
 * pretended pixel ratio, so it is drawn in a corner. Real phones pretend nothing and are not affected. A page cannot correct
 * it, so it is measured and said. The measuring frame holds nothing but its own width.
 */
const CODE = '<script>const say=()=>parent.postMessage({hobbayWidth:innerWidth},"*");say();onresize=say;setTimeout(say,600);setTimeout(say,1500)</scr' + 'ipt>'
export async function previewFault(): Promise<boolean> {
  if (typeof document === 'undefined' || !/Mobi/.test(navigator.userAgent) || !/^(?:Win|Mac)/.test(navigator.platform) || devicePixelRatio <= 1) return false
  return new Promise((res) => {
    const f = document.createElement('iframe'), end = (v: boolean) => { window.removeEventListener('message', on); clearTimeout(t); f.remove(); res(v) }
    const on = (e: MessageEvent) => { const w = (e.data as { hobbayWidth?: number } | null)?.hobbayWidth; if (e.source === f.contentWindow && typeof w === 'number' && w > 0 && w < 270) end(true) }          // the first report can come before the fault shows
    const t = setTimeout(() => end(false), 2500)
    f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1; f.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:20px;opacity:0;pointer-events:none;border:0'
    window.addEventListener('message', on); f.src = `data:text/html,${encodeURIComponent(CODE)}`; document.body.append(f)
  })
}
