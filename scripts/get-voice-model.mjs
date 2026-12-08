// Fetches the on-device speech model for the "Bobo" wake word (Vosk small Indian English, Apache-2.0) into public/voice.
// It is served from the app's own address; microphone audio is never sent anywhere.
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
const out = 'public/voice/model-en-in.tar.gz'
const url = 'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-in-0.4.tar.gz'
const SIZE = 37561269
if (!existsSync(out) || statSync(out).size !== SIZE) {
  mkdirSync('public/voice', { recursive: true })
  const res = await fetch(url)
  const body = res.ok ? Buffer.from(await res.arrayBuffer()) : null
  if (!body || body.length !== SIZE) throw new Error(`Could not download the voice model (${res.status}). Check the connection and run the build again.`)
  writeFileSync(`${out}.part`, body); renameSync(`${out}.part`, out)
  console.log('Voice model downloaded to public/voice')
}
