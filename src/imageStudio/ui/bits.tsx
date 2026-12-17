import { useEffect, useState } from 'react'
import { Button } from '@/components/ui'
import { Download, Share2 } from 'lucide-react'
import type { Quota } from '../api'

/** A picture's blob as a URL, released when it is no longer shown. */
export function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState('')
  useEffect(() => { if (!blob) { setUrl(''); return }; const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u) }, [blob])
  return url
}
export const ext = (b: Blob) => (b.type === 'image/png' ? 'png' : b.type === 'image/webp' ? 'webp' : 'jpg')
export function download(blob: Blob, name: string) {
  const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = `${name}.${ext(blob)}`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000)
}
/** Shares the file where the device allows it; otherwise says so (nothing is uploaded by Hobbay). */
export async function shareImage(blob: Blob, title: string): Promise<'shared' | 'unsupported' | 'cancelled'> {
  const file = new File([blob], `hobbay-image.${ext(blob)}`, { type: blob.type })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (!nav.share || !nav.canShare?.({ files: [file] })) return 'unsupported'
  try { await nav.share({ files: [file], title }); return 'shared' } catch { return 'cancelled' }
}
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'image'

/** "Hobbay Free Plan, Used 3 / 10": figures come from the server, never from this device's clock. */
export function QuotaCard({ quota, error, limit, setup }: { quota: Quota | null; error: string; limit: number; setup?: string }) {
  const left = quota ? Math.max(0, quota.resetAt - Date.now()) : 0
  const h = Math.floor(left / 3_600_000), m = Math.floor((left % 3_600_000) / 60_000)
  return (
    <section aria-label="Free plan" className="rounded-2xl border border-[#f1c9a5]/50 bg-gradient-to-br from-[#fff7ec]/90 to-[#fbe3cb]/60 p-4 backdrop-blur-xl dark:border-[#e9b98a]/20 dark:from-[#3a3027]/70 dark:to-[#2d241b]/60">
      <p className="text-[11px] font-medium uppercase tracking-[.14em] text-[#a8683a] dark:text-[#e9b98a]">Hobbay Free Plan</p>
      <p className="mt-1 text-[15px] font-semibold">{limit} generations per day</p>
      {quota ? (
        <>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/10" role="progressbar" aria-label="Free images used today" aria-valuemin={0} aria-valuemax={quota.limit} aria-valuenow={quota.used}><i className="block h-full rounded-full bg-gradient-to-r from-[#f6b98a] to-[#e48a4a] transition-all duration-700" style={{ width: `${Math.min(100, (quota.used / quota.limit) * 100)}%` }} /></div>
          <p className="mt-2 text-[13px]">Used: {quota.used} / {quota.limit} · Remaining: {quota.remaining}</p>
          <p className="text-[12px] text-muted">Reset time: Tomorrow at 12:00 AM IST ({h}h {m}m from now)</p>
        </>
      ) : <p className="mt-2 text-[13px] text-muted">{error || 'Checking your allowance…'}</p>}
      {setup && <p className="mt-2 text-[12px] text-warn">{setup}</p>}
    </section>
  )
}
export function ImageActions({ blob, name, onShareResult }: { blob: Blob; name: string; onShareResult: (s: string) => void }) {
  return <>
    <Button size="sm" icon={<Download size={14} />} onClick={() => download(blob, name)}>Download</Button>
    <Button size="sm" icon={<Share2 size={14} />} onClick={async () => { const r = await shareImage(blob, 'Made with Hobbay'); onShareResult(r === 'unsupported' ? 'Sharing files isn’t available on this device. Use Download instead.' : r === 'shared' ? 'Shared.' : '') }}>Share</Button>
  </>
}
