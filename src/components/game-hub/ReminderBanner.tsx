import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '@/components/ui'
import { getDaily } from '@/db/db'
import { useApp } from '@/store/app'

/** A quiet evening nudge (only when the user turned reminders on and today's goal is unmet). */
export function ReminderBanner() {
  const reminders = useApp((s) => s.settings.reminders)
  const goal = useApp((s) => s.settings.dailyGoalMinutes)
  const [min, setMin] = useState<number | null>(null)
  useEffect(() => { void getDaily().then((d) => setMin(Math.round(d.practiceMs / 60000))) }, [])
  if (!reminders || min === null || min >= goal || new Date().getHours() < 17) return null
  return <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 p-4 text-sm"><span>A gentle reminder: {goal - min} minutes left of today’s {goal}-minute goal. Totally optional.</span><Link to="/hub" className="text-accent hover:underline">Open Games</Link></Card>
}
