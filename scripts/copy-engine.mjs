// Copies the Stockfish WASM engine from node_modules into public/engine so it is
// bundled with the app and precached by the service worker (fully offline).
import { copyFileSync, mkdirSync, existsSync } from 'node:fs'
const src = 'node_modules/stockfish/bin'
const files = ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']
mkdirSync('public/engine', { recursive: true })
for (const f of files) {
  if (!existsSync(`${src}/${f}`)) throw new Error(`Missing ${src}/${f} — run npm install`)
  copyFileSync(`${src}/${f}`, `public/engine/${f}`)
}
copyFileSync('node_modules/stockfish/Copying.txt', 'public/engine/LICENSE-stockfish-GPL3.txt')
console.log('Stockfish engine copied to public/engine')
