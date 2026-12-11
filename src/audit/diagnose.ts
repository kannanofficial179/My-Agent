/**
 * Why a finding happens. "confirmed" is read straight from the data, "likely" is the usual reason for that evidence,
 * "unknown" says the app doesn't record enough to tell. Nothing is guessed past that.
 */
import type { Confidence, Found } from './types'

type Cause = [cause: string, confidence: Confidence]
const KNOWN: Record<string, Cause> = {
  'db.stores': ['The database on this device is older or damaged compared with what this version expects.', 'likely'],
  'notes.fields': ['Some saved fields are the wrong type. What wrote them isn’t recorded.', 'unknown'],
  'tasks.fields': ['Some saved fields are the wrong type. What wrote them isn’t recorded.', 'unknown'],
  'progress.data': ['A total was saved as something other than a number. What wrote it isn’t recorded.', 'unknown'],
  'home.events': ['The saved date isn’t a date.', 'confirmed'],
  'home.alarms': ['The saved time isn’t a time of day.', 'confirmed'],
  'games.saves': ['The stored moves aren’t legal from the stored starting position.', 'confirmed'],
  'settings.values': ['A saved value is outside what the setting allows, often from an older version or a restored backup.', 'likely'],
  'music.duplicateSongs': ['The same upload was added more than once, or arrived from a backup or another device under a second id.', 'likely'],
  'music.deadRefs': ['Songs were removed without being taken out of these playlists, or a restore brought a list without its songs. Which isn’t recorded.', 'unknown'],
  'music.duplicateLists': ['Another device or an earlier version made the same collection under a different id.', 'likely'],
  'music.lostAudio': ['The file isn’t on this device: audio files don’t travel with sync or backup, and the browser may clear them.', 'likely'],
  'music.orphanFiles': ['A song was removed or replaced while its file stayed behind.', 'likely'],
  'music.covers': ['These collections were made while cover lookup was off or offline.', 'likely'],
  'music.unsearched': ['Nobody has asked for these songs yet.', 'confirmed'],
  'streaming.items': ['Videos were removed without being taken out of these playlists.', 'likely'],
  'streaming.history': ['The videos were deleted after you watched them.', 'confirmed'],
  'assistant.workflows': ['The step names an action this version doesn’t have.', 'confirmed'],
  'assistant.orphanMessages': ['Their conversation is gone, from a deletion that was interrupted or a partial restore.', 'likely'],
  'security.aiUrl': ['The provider address you saved starts with http://.', 'confirmed'],
  'security.https': ['The page itself was loaded over http.', 'confirmed'],
  'storage.persist': ['The browser hasn’t been asked, or declined, to keep this app’s data.', 'confirmed'],
  'storage.full': ['This app’s stored data is close to the browser’s limit.', 'confirmed'],
  'notifications.permission': ['Notification permission hasn’t been granted.', 'confirmed'],
  'pwa.worker': ['No service worker is registered for this page.', 'confirmed'],
  'pwa.update': ['The published code is newer than the copy running here.', 'confirmed'],
  'backend.error': ['The server function answered with a 5xx error. Its logs, which the app can’t read, say why.', 'unknown'],
  'reminders.time': ['The saved reminder has no time.', 'confirmed'],
}
/** Errors the app really hit, matched against failures with a known reason. */
const ERRORS: [RegExp, Cause][] = [
  [/dynamically imported module|importing a module script|loading (css )?chunk/i, ['A new release replaced files this open copy still asked for.', 'likely']],
  [/quota/i, ['The browser’s storage limit was reached.', 'likely']],
  [/transaction|InvalidStateError|database|IDB/i, ['The browser interrupted or closed the database connection.', 'likely']],
  [/TypeError|ReferenceError|undefined is not|cannot read prop/i, ['A mistake in the app’s code. Finding the line needs the source.', 'likely']],
]
const BY_START: [string, Cause][] = [
  ['plugins.', ['The provider no longer accepts the saved sign-in: it expired or was revoked.', 'likely']],
  ['usage.', ['The provider’s allowance for the period is used up. It is on their side.', 'confirmed']],
  ['sync.', ['The last attempt to reach your account failed with the message shown.', 'confirmed']],
  ['a11y.', ['Controls were written without a text label.', 'confirmed']],
  ['layout.', ['Something on that screen is wider than the window.', 'likely']],
]

export function diagnose<F extends Found>(f: F): F {
  if (f.cause) return f
  const [cause, confidence]: Cause = KNOWN[f.id]
    ?? (f.id.startsWith('error.') ? ERRORS.find(([re]) => re.test(f.id))?.[1] : BY_START.find(([s]) => f.id.startsWith(s))?.[1])
    ?? ['The cause couldn’t be established from inside the app.', 'unknown']
  return { ...f, cause, confidence }
}
