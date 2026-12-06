import { setPreprocessor } from './dialogue'
import { workflowPreprocess } from './workflow/chat'
import { engine } from './workflow/engine'
import { outbox } from './outbox'

let started = false
/** Wire the assistant: natural-language automations, the workflow engine (scheduler + event triggers) and its notifications. */
export async function startAgent() {
  setPreprocessor(workflowPreprocess)
  if (started) return
  started = true
  engine.configure({ notify: (text) => outbox.post({ text }) })
  await engine.start()
}
export { handleMessage } from './dialogue'
