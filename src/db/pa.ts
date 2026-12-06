import { getDb } from './db'
import type { Alarm, CalEvent, FocusSession, Note, Reminder, Task } from './types'

type Row = { notes: Note; tasks: Task; reminders: Reminder; alarms: Alarm; events: CalEvent; focusSessions: FocusSession }
export type PAStore = keyof Row

export async function paList<S extends PAStore>(store: S): Promise<Row[S][]> { return (await (await getDb()).getAll(store)) as Row[S][] }
export async function paPut<S extends PAStore>(store: S, row: Row[S]) { await (await getDb()).put(store, row as never) }
export async function paDelete(store: PAStore, id: string) { await (await getDb()).delete(store, id) }
