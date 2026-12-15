/** What can honestly be said about why two devices couldn't connect, from what the browser reports about this device's network. */
export interface Step { text: string; action?: 'settings' | 'rename' | 'retry' }
interface NetInfo { type?: string; effectiveType?: string; saveData?: boolean }
export function networkSteps(samePeerName: boolean): { headline: string; steps: Step[] } {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine
  const c = (navigator as Navigator & { connection?: NetInfo }).connection
  const steps: Step[] = []
  let headline = 'The two devices couldn’t find a path to each other.'
  if (!online) { headline = 'This device is offline.'; steps.push({ text: 'Turn on Wi-Fi (or mobile data) in your device settings, then try again.', action: 'retry' }) }
  else if (c?.type === 'cellular') { headline = 'This device is on mobile data.'; steps.push({ text: 'Mobile networks usually block direct device-to-device links. Connect both devices to the same Wi-Fi.' }) }
  else steps.push({ text: 'Make sure both devices are on the same Wi-Fi network (not a guest network — those often isolate devices).' })
  steps.push({ text: 'No Wi-Fi around? Turn on a hotspot on one device and join it from the other, then try again.', action: 'retry' })
  if (samePeerName) steps.push({ text: 'Both devices have the same name. Give each its own name so you can tell them apart.', action: 'rename' })
  steps.push({ text: 'Still failing on different networks? Add your own relay (TURN) server in sharing settings.', action: 'settings' })
  return { headline, steps }
}
