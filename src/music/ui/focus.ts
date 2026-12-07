/**
 * Where to put a square crop on a wide cover so the people stay in it. A light, on-device estimate: it looks for skin-coloured,
 * detailed areas (faces and hands), not a face-recognition model. Returns the CSS object-position (0 = left, 1 = right); 0.5 when unsure.
 */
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

const known = new Map<string, number>()
export function findFocus(src: string): Promise<number> {
  const had = known.get(src); if (had !== undefined) return Promise.resolve(had)
  return new Promise((resolve) => {
    const img = new Image(); img.crossOrigin = 'anonymous'
    img.onerror = () => resolve(0.5)
    img.onload = () => {
      try {
        const h = 90; const w = Math.max(1, Math.round((img.naturalWidth / img.naturalHeight) * h))
        const c = document.createElement('canvas'); c.width = w; c.height = h
        const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0, w, h)
        const x = focusX(g.getImageData(0, 0, w, h).data, w, h); known.set(src, x); resolve(x)
      } catch { resolve(0.5) }
    }
    img.src = src
  })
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
