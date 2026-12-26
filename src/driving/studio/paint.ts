/** Paints a photographed car: only where its mask says "paint". Light and shade come from the photo; glass, lamps, tyres and chrome are left as they are. */
const loading = new Map<string, Promise<ImageBitmap>>()
/** Each picture is fetched once per visit, and only when it is shown. */
export function picture(url: string): Promise<ImageBitmap> {
  let p = loading.get(url)
  if (!p) { p = fetch(url).then((r) => { if (!r.ok || !/^image\//.test(r.headers.get('content-type') ?? 'image/')) throw new Error('missing'); return r.blob() }).then((b) => createImageBitmap(b)); loading.set(url, p); p.catch(() => loading.delete(url)); if (loading.size > 6) loading.delete(loading.keys().next().value!) }
  return p
}
/** Pure, so it can be tested: `px` and `mask` are RGBA of the same size; `px` is changed in place. */
export function repaint(px: Uint8ClampedArray, mask: Uint8ClampedArray, hex: string): void {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), lum = (i: number) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
  const h = new Uint32Array(256); let n = 0; for (let i = 0; i < px.length; i += 4) if (mask[i] > 200 && px[i + 3] > 200) { h[Math.round(lum(i))]++; n++ }
  if (!n) return
  // what fully lit paint looks like in this photo
  let at = 255, sum = 0; for (; at > 1; at--) { sum += h[at]; if (sum > n * 0.2) break }
  const full = Math.max(40, at), light = (0.299 * r + 0.587 * g + 0.114 * b) / 255, contrast = 1 + (1 - light) * 0.75
  for (let i = 0; i < px.length; i += 4) {
    const a = mask[i] / 255; if (!a || !px[i + 3]) continue
    const s = lum(i) / full, shade = Math.min(1, s) ** contrast, shine = Math.max(0, s - 1) * 1.6 + Math.max(0, s - 0.72) * 0.16 * (1 - light)
    for (const [k, c] of [[0, r], [1, g], [2, b]]) { const v = c * shade, out = v + (255 - v) * Math.min(1, shine); px[i + k] = px[i + k] * (1 - a) + out * a }
  }
}
export async function paintCar(canvas: HTMLCanvasElement, photo: string, mask: string | undefined, hex: string): Promise<void> {
  const [im, mk] = await Promise.all([picture(photo), hex && mask ? picture(mask) : null]), g = canvas.getContext('2d', { willReadFrequently: true }); if (!g) return
  const off = new OffscreenCanvas(im.width, im.height), o = off.getContext('2d', { willReadFrequently: true })!; o.drawImage(im, 0, 0)
  if (mk) { const d = o.getImageData(0, 0, im.width, im.height), m = new OffscreenCanvas(im.width, im.height).getContext('2d')!; m.drawImage(mk, 0, 0, im.width, im.height); repaint(d.data, m.getImageData(0, 0, im.width, im.height).data, hex); o.putImageData(d, 0, 0) }
  canvas.width = im.width; canvas.height = im.height; g.drawImage(off, 0, 0)
}
