// Copies the picture-text reader (Tesseract) and its English and Tamil data into public/ocr, so reading a picture
// never contacts another company's server. Not precached: the browser downloads it the first time it is needed.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
const files = {
  'tesseract.js/dist/worker.min.js': 'worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.wasm.js': '',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js': '',
  'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js': '',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz': '',
  '@tesseract.js-data/tam/4.0.0_best_int/tam.traineddata.gz': '',
  'tesseract.js-core/LICENSE': 'LICENSE-tesseract-Apache2.txt',
}
mkdirSync('public/ocr', { recursive: true })
for (const [from, to] of Object.entries(files)) {
  const src = `node_modules/${from}`
  if (!existsSync(src)) throw new Error(`Missing ${src} — run npm install`)
  copyFileSync(src, `public/ocr/${to || from.split('/').pop()}`)
}
console.log('Picture text reader copied to public/ocr')
