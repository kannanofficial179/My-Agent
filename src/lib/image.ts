/** Shrinks a picture to a JPEG data URL small enough to live inside a note (and its backups). Never uploads anything. */
export const MAX_NOTE_PHOTOS = 6
export async function compressImage(file: Blob, max = 1280, quality = 0.74): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => null)
  if (!bmp) throw new Error('That picture couldn’t be read.')
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale))
  const ctx = c.getContext('2d'); if (!ctx) throw new Error('This browser can’t process pictures.')
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.()
  return c.toDataURL('image/jpeg', quality)
}
