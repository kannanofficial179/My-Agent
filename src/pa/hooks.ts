import { useEffect, useState } from 'react'

/** Re-renders every `ms` milliseconds with the current Date (drives clocks and countdowns). */
export function useNow(ms = 1000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const id = setInterval(() => setNow(new Date()), ms); return () => clearInterval(id) }, [ms])
  return now
}
