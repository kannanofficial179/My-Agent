import { askConfirm } from '../../components/Dialogs'
import { useRef, useState } from 'react'
import { ImagePlus, RotateCcw, Trash2 } from 'lucide-react'
import { Button, Segmented, cx } from '@/components/ui'
import { BG_PAGES, DEFAULT_BG, SCENES, clean, imageCss, layerStyle, useBackground, type BackgroundPrefs } from '../background'
import { errorText } from './common'
import { ImageCropper } from '@/components/ImageCropper'

/** The one place to personalise the background. Choices are drafted and previewed first; "Apply" saves them. */
export function BackgroundSection() {
  const applied = useBackground((s) => s.prefs); const url = useBackground((s) => s.customUrl); const hasCustom = useBackground((s) => s.hasCustom)
  const [draft, setDraft] = useState<BackgroundPrefs>(applied); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const file = useRef<HTMLInputElement>(null); const [crop, setCrop] = useState<File | null>(null)
  const B = useBackground.getState()
  const dirty = JSON.stringify(clean(draft)) !== JSON.stringify(applied)
  const st = layerStyle(clean(draft), imageCss(draft, url))
  const upload = async (f?: File) => {
    if (!f) return; setBusy(true); setErr('')
    try { await B.saveUpload(f); setDraft(useBackground.getState().prefs) } catch (e) { setErr(errorText(e)) } finally { setBusy(false); if (file.current) file.current.value = '' }
  }
  const upd = (p: Partial<BackgroundPrefs>) => setDraft((d) => ({ ...d, ...p }))
  const slider = (label: string, k: 'opacity' | 'blur' | 'brightness', min: number, max: number, step: number, show: (n: number) => string) => (
    <label className="block text-[13px] text-muted"><span className="flex justify-between"><span>{label}</span><span className="tabular-nums text-ink">{show(draft[k])}</span></span>
      <input type="range" min={min} max={max} step={step} value={draft[k]} onChange={(e) => upd({ [k]: Number(e.target.value) })} className="music-range mt-1" aria-label={label} /></label>)
  return (
    <div className="space-y-4" data-testid="bg-section">
      <div><h3 className="text-[17px] font-semibold">Personalize background</h3><p className="mt-0.5 text-sm text-muted">Optional. Pick a picture for the app’s background; Hobbay keeps a soft veil over it so text stays readable. Colours and theme don’t change.</p></div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="relative h-44 overflow-hidden rounded-2xl border border-line bg-bg" aria-label="Background preview" role="img">
            {st && <><div className="absolute inset-0" style={st.image} /><div className="absolute inset-0" style={st.veil} /></>}
            <div className="relative m-4 w-44 rounded-2xl border border-line bg-[var(--glass-strong)] p-3 text-[13px] shadow-sm"><div className="font-medium">Preview card</div><div className="text-muted">Text on top of your background</div></div>
            {!st && <div className="absolute bottom-3 right-4 text-xs text-muted">No picture selected</div>}
          </div>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Built-in backgrounds">
            {SCENES.map((s) => <button key={s.id} role="radio" aria-checked={draft.source === 'builtin' && draft.id === s.id} aria-label={s.label} title={`${s.group} · ${s.label}`} onClick={() => upd({ source: 'builtin', id: s.id })} className={cx('h-14 rounded-xl border bg-cover bg-center transition', draft.source === 'builtin' && draft.id === s.id ? 'border-accent ring-2 ring-accent/40' : 'border-line hover:border-muted')} style={{ backgroundImage: s.css }} />)}
            {hasCustom && url && <button role="radio" aria-checked={draft.source === 'custom'} aria-label="My picture" onClick={() => upd({ source: 'custom', id: 'custom' })} className={cx('h-14 rounded-xl border bg-cover bg-center', draft.source === 'custom' ? 'border-accent ring-2 ring-accent/40' : 'border-line')} style={{ backgroundImage: `url("${url}")` }} />}
          </div>
          <div className="flex flex-wrap gap-2">
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { if (/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) setCrop(f); else setErr('Choose a PNG, JPEG, WebP or GIF picture.') } e.target.value = '' }} aria-label="Upload a background picture" />
            <Button size="sm" icon={<ImagePlus size={14} />} disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Saving…' : hasCustom ? 'Replace my picture' : 'Upload a picture'}</Button>
            {hasCustom && <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => { void askConfirm('Remove your uploaded picture?', { body: 'It is deleted from this device.', yes: 'Remove', danger: true }).then((ok) => { if (ok) void B.removeCustom().then(() => setDraft(useBackground.getState().prefs)) }) }}>Remove my picture</Button>}
          </div>
          <p className="text-xs text-muted">Your picture stays on this device only. It is shrunk to fit and is not included in backups or the cloud copy.</p>
        </div>
        <div className="space-y-3">
          {slider('Picture strength', 'opacity', 0.1, 1, 0.05, (n) => `${Math.round(n * 100)}%`)}
          {slider('Blur', 'blur', 0, 24, 1, (n) => `${n}px`)}
          {slider('Brightness', 'brightness', 60, 140, 5, (n) => `${n}%`)}
          <div className="space-y-1.5"><div className="text-[13px] text-muted">Position</div><Segmented label="Position" value={draft.position} onChange={(position) => upd({ position })} options={(['center', 'top', 'bottom', 'left', 'right'] as const).map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} /></div>
          <div className="space-y-1.5"><div className="text-[13px] text-muted">Show on</div>
            <ul className="grid grid-cols-2 gap-1.5" aria-label="Pages that show the background">
              <li className="col-span-2"><label className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-[13px]"><input type="checkbox" checked={!draft.pages.length} onChange={() => upd({ pages: [] })} />Every page</label></li>
              {BG_PAGES.map((g) => <li key={g.id}><label className="flex min-w-0 items-center gap-2 rounded-xl border border-line px-3 py-2 text-[13px]"><input type="checkbox" checked={draft.pages.includes(g.id)} onChange={(e) => upd({ pages: e.target.checked ? [...draft.pages, g.id] : draft.pages.filter((x) => x !== g.id) })} /><span className="min-w-0 truncate">{g.label}</span></label></li>)}
            </ul></div>
          <div className="space-y-1.5"><div className="text-[13px] text-muted">Fit</div><Segmented label="Fit" value={draft.fit} onChange={(fit) => upd({ fit })} options={[{ value: 'cover', label: 'Fill (cover)' }, { value: 'contain', label: 'Whole picture (contain)' }]} /></div>
        </div>
      </div>
      {crop && <ImageCropper file={crop} aspect={16 / 10} outWidth={1600} title="Crop background" onCancel={() => setCrop(null)} onSkip={() => { const f = crop; setCrop(null); void upload(f) }} onDone={(c) => { const f = new File([c.blob], crop.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }); setCrop(null); void upload(f) }} />}
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button icon={<RotateCcw size={14} />} onClick={() => { B.reset(); setDraft(DEFAULT_BG) }} disabled={applied.source === 'none' && !dirty}>Reset to original</Button>
        <Button variant="primary" disabled={!dirty} onClick={() => { B.set(clean(draft)) }}>{draft.source === 'none' ? 'Apply' : 'Apply background'}</Button>
      </div>
    </div>
  )
}
