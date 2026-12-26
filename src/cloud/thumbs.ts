/** A small picture for the grid, made on this device from the file itself. The file is never changed. */
export interface Look { width: number | null; height: number | null; duration: number | null; thumb: Blob | null }
const SIDE = 480
const none: Look = { width: null, height: null, duration: null, thumb: null }

async function shrink(src: CanvasImageSource, w: number, h: number): Promise<Blob | null> {
  const k = Math.min(1, SIDE / Math.min(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
  // a very long strip would still be huge
  if (Math.max(c.width, c.height) > 1600) { const z = 1600 / Math.max(c.width, c.height); c.width = Math.max(1, c.width * z); c.height = Math.max(1, c.height * z) }
  const x = c.getContext('2d'); if (!x) return null
  x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height)
  const make = (type: string) => new Promise<Blob | null>((r) => c.toBlob(r, type, 0.8))
  let b = await make('image/webp'); if (b?.type !== 'image/webp') b = await make('image/jpeg')
  c.width = c.height = 0
  return b && b.size <= 1024 * 1024 ? b : null
}
async function photo(file: File): Promise<Look> {
  const b = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try { return { width: b.width, height: b.height, duration: null, thumb: await shrink(b, b.width, b.height) } } finally { b.close() }
}
async function video(file: File): Promise<Look> {
  const v = document.createElement('video'), url = URL.createObjectURL(file); v.muted = true; v.playsInline = true; v.preload = 'auto'
  const on = (name: string) => new Promise<void>((yes, no) => { v.addEventListener(name, () => yes(), { once: true }); v.addEventListener('error', () => no(new Error('unreadable')), { once: true }) })
  try {
    const first = on('loadeddata'); v.src = url; await first
    const duration = Number.isFinite(v.duration) ? v.duration : null, width = v.videoWidth || null, height = v.videoHeight || null
    if (!width || !height) return { width, height, duration, thumb: null }
    const seeked = on('seeked'); v.currentTime = Math.min(1, (duration ?? 1) / 4); await seeked
    return { width, height, duration, thumb: await shrink(v, width, height) }
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url) }
}
/** Never fails and never waits long: a file this browser can't draw is still stored, just without a picture. */
export async function lookAt(file: File, kind: string): Promise<Look> {
  if (kind === 'file') return none
  const late = new Promise<Look>((r) => setTimeout(() => r(none), 15_000))
  return Promise.race([(kind === 'photo' ? photo(file) : video(file)).catch(() => none), late])
}
