/**
 * Where to put a square crop on a wide cover so the people stay in it. A light, on-device estimate: it looks for skin-coloured,
 * detailed areas (faces and hands), not a face-recognition model. Returns the CSS object-position (0 = left, 1 = right); 0.5 when unsure.
 */
import { detectFaces, focalPoint, parseCascade, titleEnd, type Classify, type Focal } from '../faces'

export function focusX(rgba: Uint8ClampedArray, w: number, h: number): number {
  if (w <= h) return 0.5
  const col = new Array<number>(w).fill(0)
  const luma = (i: number) => 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = (y * w + x) * 4; const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2]
    const Y = luma(i); const cb = 128 - 0.169 * r - 0.331 * g + 0.5 * b; const cr = 128 + 0.5 * r - 0.419 * g - 0.081 * b
    if (Y < 50 || Y > 235 || cb < 80 || cb > 125 || cr < 137 || cr > 175) continue
    const detail = Math.min(1, (Math.abs(Y - luma(i + 4)) + Math.abs(Y - luma(i + w * 4))) / 30)   // a flat tan wall counts for little
    col[x] += (0.15 + detail) * (y < h * 0.65 ? 1 : 0.5)                                            // faces sit in the upper part
  }
  const total = col.reduce((a, b) => a + b, 0)
  if (total < w * h * 0.004) return 0.5
  // the square window holding the most; among equals, the one that centres what it holds
  let sum = col.slice(0, h).reduce((a, b) => a + b, 0); const sums = [sum]
  for (let x = h; x < w; x++) { sum += col[x] - col[x - h]; sums.push(sum) }
  const best = Math.max(...sums); const good = sums.map((s, left) => ({ s, left })).filter((v) => v.s >= best * 0.98)
  return good[Math.floor(good.length / 2)].left / (w - h)
}

let faceData: Promise<Classify | null> | null = null
const detector = () => (faceData ??= fetch(`${import.meta.env.BASE_URL}faces/facefinder.bin`)
  .then(async (r) => (r.ok ? parseCascade(await r.arrayBuffer()) : null)).catch(() => null)
  .then((c) => { if (!c) faceData = null; return c }))

const CENTRE: Focal = { x: 0.5, y: 0.5 }
const STORE = 'gm-art-focus3'
const KEEP = 800
const known = new Map<string, Focal>((() => { try { return JSON.parse(localStorage.getItem(STORE) ?? '[]') as [string, Focal][] } catch { return [] } })())
const remember = (src: string, f: Focal) => {
  known.set(src, f)
  // web addresses only: a file's embedded cover is itself the "address" and far too long to store twice
  try { localStorage.setItem(STORE, JSON.stringify([...known].filter(([k]) => k.startsWith('http')).slice(-KEEP))) } catch { /* full: it is only a saved calculation */ }
}
export const knownFocus = (src: string) => known.get(src)

/** Looks at the picture itself. One at a time, so a screen full of covers doesn't freeze the app. */
let queue: Promise<unknown> = Promise.resolve()
export function findFocus(src: string): Promise<Focal> {
  const had = known.get(src); if (had) return Promise.resolve(had)
  const job = queue.then(() => known.get(src) ?? analyse(src))
  queue = job.catch(() => {})
  return job
}
async function analyse(src: string): Promise<Focal> {
  const img = await new Promise<HTMLImageElement | null>((resolve) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onerror = () => resolve(null); i.onload = () => resolve(i); i.src = src })
  if (!img?.naturalWidth) return CENTRE
  try {
    const w = Math.min(320, img.naturalWidth); const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w))
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0, w, h)
    const rgba = g.getImageData(0, 0, w, h).data
    const classify = await detector()
    const gray = new Uint8Array(w * h)
    for (let i = 0; i < gray.length; i++) gray[i] = (2 * rgba[i * 4] + 7 * rgba[i * 4 + 1] + rgba[i * 4 + 2]) / 10
    const faces = classify ? detectFaces(gray, w, h, classify) : []
    const title = h > w ? titleEnd(rgba, w, h) : undefined               // posters: keep the title too
    const found: Focal = faces.length || h > w ? focalPoint(faces, w, h, title) : { x: focusX(rgba, w, h), y: 0.5 }
    if (classify) remember(src, found)                      // without the detector, look again another time
    return found
  } catch { return CENTRE }
}

/** Share of the height taken by the black cinema bar at the top (and the same at the bottom) of one 16:9 video frame. null = the frame is all dark. */
export function barFraction(rgba: Uint8ClampedArray, w: number, h: number): number | null {
  const dark = (y: number) => { let lit = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (rgba[i] + rgba[i + 1] + rgba[i + 2] > 72) lit++ } return lit < w * 0.03 }
  let top = 0; while (top < h / 2 && dark(top)) top++
  if (top >= h / 2) return null
  let bottom = 0; while (bottom < h / 2 && dark(h - 1 - bottom)) bottom++
  return Math.min(top, bottom) / h
}

const bars = new Map<string, number>()
/** Checks three real frames of the video; the smallest bar wins, so a dark scene never cuts into the picture. */
export async function findBars(videoId: string): Promise<number> {
  const had = bars.get(videoId); if (had !== undefined) return had
  const one = (n: number) => new Promise<number | null>((resolve) => {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.onerror = () => resolve(null)
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 160; c.height = 90
        const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0, 160, 90)
        resolve(barFraction(g.getImageData(0, 0, 160, 90).data, 160, 90))
      } catch { resolve(null) }
    }
    img.src = `https://i.ytimg.com/vi/${videoId}/mq${n}.jpg`
  })
  const found = (await Promise.all([1, 2, 3].map(one))).filter((x): x is number => x !== null)
  const least = found.length ? Math.min(...found) : 0
  const bar = least < 0.04 ? 0 : Math.min(least, 0.14)
  if (found.length) bars.set(videoId, bar)
  return bar
}
