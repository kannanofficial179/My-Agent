/** A picture shrunk to a small square (cropped to fill) and returned as a data URL, so it can live inside a record on this device. */
export async function smallImage(file: File, size = 128): Promise<string> {
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) throw new Error('Choose a PNG, JPEG, WebP or GIF picture.')
  if (file.size > 25 * 1024 * 1024) throw new Error('That picture is larger than 25 MB.')
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('That picture could not be read.') })
  const k = Math.max(size / bmp.width, size / bmp.height)
  const c = document.createElement('canvas'); c.width = size; c.height = size
  c.getContext('2d')!.drawImage(bmp, (size - bmp.width * k) / 2, (size - bmp.height * k) / 2, bmp.width * k, bmp.height * k); bmp.close()
  return c.toDataURL('image/jpeg', 0.85)
}
