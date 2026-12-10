/**
 * Finds faces in a picture, on the device, with the pico method (N. Markus, MIT; data file in /public/faces). It is a
 * small cascade of pixel comparisons — it says where faces are, never whose they are. Nothing leaves the device.
 */
export interface Face { x: number; y: number; size: number; score: number }
export type Classify = (row: number, col: number, size: number, gray: Uint8Array, width: number) => number

export function parseCascade(data: ArrayBuffer): Classify {
  const view = new DataView(data); const bytes = new Int8Array(data)
  let p = 8
  const depth = view.getInt32(p, true); const trees = view.getInt32(p + 4, true); p += 8
  const leaves = 1 << depth
  const codes = new Int8Array(trees * 4 * leaves); const preds = new Float32Array(trees * leaves); const limit = new Float32Array(trees)
  for (let t = 0; t < trees; t++) {
    codes.set(bytes.subarray(p, p + 4 * leaves - 4), t * 4 * leaves + 4); p += 4 * leaves - 4
    for (let i = 0; i < leaves; i++, p += 4) preds[t * leaves + i] = view.getFloat32(p, true)
    limit[t] = view.getFloat32(p, true); p += 4
  }
  return (row, col, size, gray, width) => {
    const r = row * 256; const c = col * 256
    let score = 0
    for (let t = 0, root = 0; t < trees; t++, root += 4 * leaves) {
      let node = 1
      for (let d = 0; d < depth; d++) {
        const k = root + 4 * node
        node = 2 * node + (gray[((r + codes[k] * size) >> 8) * width + ((c + codes[k + 1] * size) >> 8)] <= gray[((r + codes[k + 2] * size) >> 8) * width + ((c + codes[k + 3] * size) >> 8)] ? 1 : 0)
      }
      score += preds[t * leaves + node - leaves]
      if (score <= limit[t]) return -1
    }
    return score - limit[trees - 1]
  }
}

const overlap = (a: Face, b: Face) => {
  const side = (p: 'x' | 'y') => Math.max(0, Math.min(a[p] + a.size / 2, b[p] + b.size / 2) - Math.max(a[p] - a.size / 2, b[p] - b.size / 2))
  const both = side('x') * side('y')
  return both / (a.size * a.size + b.size * b.size - both)
}

/** Faces in a grayscale picture, strongest first. Weak, one-off hits (patterns that merely look face-like) are dropped. */
export function detectFaces(gray: Uint8Array, width: number, height: number, classify: Classify, minScore = 12): Face[] {
  const hits: Face[] = []
  const largest = Math.min(width, height)
  for (let size = Math.max(20, Math.round(largest * 0.06)); size <= largest; size *= 1.1) {
    const step = Math.max(Math.floor(0.1 * size), 1); const edge = Math.floor(size / 2) + 1
    for (let y = edge; y <= height - edge; y += step) for (let x = edge; x <= width - edge; x += step) {
      const score = classify(y, x, Math.floor(size), gray, width)
      if (score > 0) hits.push({ x, y, size, score })
    }
  }
  hits.sort((a, b) => b.score - a.score)
  const used = new Array<boolean>(hits.length).fill(false)
  const faces: Face[] = []
  hits.forEach((first, i) => {
    if (used[i]) return
    let x = 0, y = 0, size = 0, score = 0, n = 0
    for (let j = i; j < hits.length; j++) if (!used[j] && overlap(first, hits[j]) > 0.2) { used[j] = true; x += hits[j].x; y += hits[j].y; size += hits[j].size; score += hits[j].score; n++ }
    if (score >= minScore) faces.push({ x: x / n, y: y / n, size: size / n, score })
  })
  return faces.sort((a, b) => b.score - a.score)
}

export interface Focal { x: number; y: number }

export type TitleEnd = 'top' | 'bottom'
/**
 * Which end of a poster carries the film's title. Lettering is a run of sharp colour changes along a line; only the
 * middle of the width is read, where titles sit and where scenery at the edges can't mislead. Undefined when neither
 * end stands out.
 */
export function titleEnd(rgba: Uint8ClampedArray, width: number, height: number): TitleEnd | undefined {
  const from = Math.round(width * 0.2); const to = width - from
  const row = (y: number) => {
    let sharp = 0
    for (let x = from + 1; x < to; x++) { const i = (y * width + x) * 4; if (Math.max(Math.abs(rgba[i] - rgba[i - 4]), Math.abs(rgba[i + 1] - rgba[i - 3]), Math.abs(rgba[i + 2] - rgba[i - 2])) > 60) sharp++ }
    return (sharp / (to - from)) ** 2
  }
  const band = Math.floor(height * 0.3)
  let top = 0; let bottom = 0
  for (let y = 0; y < band; y++) { top += row(y); bottom += row(height - 1 - y) }
  return top > bottom * 1.08 ? 'top' : bottom > top * 1.08 ? 'bottom' : undefined
}

/**
 * Where to place a square cut from the picture (CSS object-position: 0 = left/top, 1 = right/bottom). The most
 * important faces — bigger and surer ones count more — are kept whole, and the square then reaches as far towards the
 * film's title as it can without cutting them, so a poster keeps both.
 */
export function focalPoint(faces: Face[], width: number, height: number, title?: TitleEnd): Focal {
  const side = Math.min(width, height)
  const along = (axis: 'x' | 'y', length: number) => {
    const room = length - side
    const end = axis === 'y' ? title : undefined
    // with no face to protect, lean towards the title without cutting off the other end
    if (room <= 0 || !faces.length) return room > 0 && end ? (end === 'top' ? 0.25 : 0.75) : 0.5
    const weight = (f: Face) => f.size * f.size * Math.min(f.score, 200)
    const all = faces.reduce((n, f) => n + weight(f), 0)
    // faces look best a little above the middle
    const ideal = end ? (end === 'top' ? 0 : room) : faces.reduce((n, f) => n + f[axis] * weight(f), 0) / all - side * (axis === 'y' ? 0.42 : 0.5)
    let best = 0; let most = -1
    for (let start = 0; start <= room; start++) {
      // room above a face for hair, and below it for the chin, so neither sits on the edge
      const held = faces.reduce((n, f) => n + (Math.max(0, f[axis] - f.size * (axis === 'y' ? 0.75 : 0.5)) >= start && Math.min(length, f[axis] + f.size * (axis === 'y' ? 0.7 : 0.5)) <= start + side ? weight(f) : 0), 0)
      if (held > most || (held === most && Math.abs(start - ideal) < Math.abs(best - ideal))) { most = held; best = start }
    }
    return best / room
  }
  return { x: along('x', width), y: along('y', height) }
}
