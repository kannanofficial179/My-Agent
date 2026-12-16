import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePA } from './store'
import { acknowledgeAlarm, alarmState } from './logic'
import { useApp } from '@/store/app'
import { wipeAll } from '@/db/db'
import type { Alarm } from '@/db/types'

const at = (d: number, h: number, m = 0) => new Date(2026, 5, d, h, m)
const alarm = (time: string): Alarm => ({ id: 'a', label: '', time, days: [0, 1, 2, 3, 4, 5, 6], enabled: true, createdAt: 0 })

describe('stopping an alarm', () => {
  it('last night’s alarm stopped this morning still rings tonight', () => {
    const stopped = acknowledgeAlarm(alarm('22:00'), at(11, 7))
    expect(alarmState(stopped, at(11, 22, 1))).toBe('due')
  })
  it('an alarm stopped just after midnight still rings the next night', () => {
    const stopped = acknowledgeAlarm(alarm('23:55'), at(11, 0, 2))
    expect(alarmState(stopped, at(11, 23, 56))).toBe('due')
  })
  it('an alarm stopped on the same day does not ring again that day', () => {
    const stopped = acknowledgeAlarm(alarm('07:00'), at(11, 7, 3))
    expect(alarmState(stopped, at(11, 7, 4))).toBe('idle')
    expect(alarmState(stopped, at(12, 7, 1))).toBe('due')
  })
})

describe('personal assistant store', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(at(11, 9))
    localStorage.clear(); await wipeAll()
    usePA.setState({ notes: [], tasks: [], reminders: [], alarms: [], events: [], focus: [], active: null, rings: [] })
  })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('a focus session that ended while the app was closed counts its planned length only', async () => {
    usePA.getState().startFocus(25)
    vi.setSystemTime(at(11, 18))
    await usePA.getState().endFocus(true)
    expect(usePA.getState().focus[0].actualMs).toBe(25 * 60000)
  })

  it('a session ended early keeps its real length', async () => {
    usePA.getState().startFocus(25)
    vi.setSystemTime(at(11, 9, 10))
    await usePA.getState().endFocus(false)
    expect(usePA.getState().focus[0].actualMs).toBe(10 * 60000)
  })

  it('deleting a ringing alarm removes its overlay', async () => {
    const a = await usePA.getState().addAlarm({ time: '09:30' })
    usePA.getState().tick(at(11, 9, 31))
    expect(usePA.getState().rings).toHaveLength(1)
    await usePA.getState().deleteAlarm(a.id)
    expect(usePA.getState().rings).toEqual([])
  })

  it('deleting a ringing reminder removes its overlay', async () => {
    const r = await usePA.getState().addReminder({ title: 'water', at: at(11, 8).getTime() })
    usePA.getState().tick()
    expect(usePA.getState().rings).toHaveLength(1)
    await usePA.getState().deleteReminder(r.id)
    expect(usePA.getState().rings).toEqual([])
  })

  it('re-ticking a task does not award XP again', async () => {
    const award = vi.fn(async () => {})
    useApp.setState({ award })
    const t = await usePA.getState().addTask({ title: 'once' })
    for (let i = 0; i < 5; i++) await usePA.getState().toggleTask(t.id)   // done, undone, done, undone, done
    expect(usePA.getState().tasks[0].done).toBe(true)
    expect(award).toHaveBeenCalledTimes(1)
  })
})
