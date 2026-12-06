/**
 * Time-zone helpers. The assistant works out "tomorrow morning" in the user's chosen zone (Asia/Kolkata by default),
 * whatever zone the device is set to.  A "zoned" Date is a normal Date whose *local fields* show the wall-clock time in that zone.
 */
export const DEFAULT_TZ = 'Asia/Kolkata'

export const deviceTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' } }
export const validTz = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false } }

/** Offset (ms) of `tz` from UTC at the given instant. */
export function tzOffsetMs(tz: string, at: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]))
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second)
  return asUtc - Math.floor(at / 1000) * 1000
}

/** The wall-clock time in `tz` right now, as a Date whose local fields hold it. */
export function toZoned(now: Date, tz: string): Date {
  if (!validTz(tz) || tz === deviceTz()) return new Date(now)
  const o = tzOffsetMs(tz, now.getTime()); const u = new Date(now.getTime() + o)
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds(), u.getUTCMilliseconds())
}

/** The real instant at which the wall clock in `tz` shows the local fields of `zoned`. */
export function fromZoned(zoned: Date, tz: string): Date {
  if (!validTz(tz) || tz === deviceTz()) return new Date(zoned)
  const asUtc = Date.UTC(zoned.getFullYear(), zoned.getMonth(), zoned.getDate(), zoned.getHours(), zoned.getMinutes(), zoned.getSeconds(), zoned.getMilliseconds())
  let guess = asUtc - tzOffsetMs(tz, asUtc)
  guess = asUtc - tzOffsetMs(tz, guess)          // second pass settles daylight-saving edges
  return new Date(guess)
}
