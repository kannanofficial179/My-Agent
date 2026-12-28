/** Meal pictures, handled on the device. Drawing a picture again leaves out its hidden details, such as where it was taken. */
export interface Shot { blob: Blob; thumb: Blob; width: number; height: number }
export const MAX_SHOTS = 6
export async function prepare(input: Blob, max = 1280): Promise<Shot> {
  if (!/^image\//.test(input.type) && input.type) throw new Error('That isn’t a picture. Choose a photo of your food.')
  if (input.size > 40 * 1024 * 1024) throw new Error('That picture is too large. Choose one under 40 MB.')
  let img: ImageBitmap
  try { img = await createImageBitmap(input, { imageOrientation: 'from-image' }) } catch { throw new Error('This picture can’t be opened here. Try a JPG or PNG.') }
  try {
    const draw = async (side: number, q: number) => {
      const k = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
      const x = c.getContext('2d'); if (!x) throw new Error('This browser can’t prepare the picture.'); x.drawImage(img, 0, 0, c.width, c.height)
      const b = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', q)); if (!b) throw new Error('This browser can’t prepare the picture.')
      return { b, w: c.width, h: c.height }
    }
    const big = await draw(max, 0.85), small = await draw(320, 0.75)
    return { blob: big.b, thumb: small.b, width: big.w, height: big.h }
  } finally { img.close() }
}
export const toDataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('The picture couldn’t be read.')); r.readAsDataURL(b) })
