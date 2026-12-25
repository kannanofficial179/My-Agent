import { getDb } from '@/db/db'
import type { AgentActionLog, AgentContextRow, ChatMessage, Conversation, Workflow, WorkflowRun } from '@/db/types'
import { newId } from '@/lib/game'
import { useAuth } from '@/lib/auth'
import { removeFilesOf } from '@/files/storage'

export const newConversation = async (title = 'New conversation'): Promise<Conversation> => { const uid = useAuth.getState().user?.uid; const c: Conversation = { id: newId(), title, createdAt: Date.now(), updatedAt: Date.now(), ...(uid ? { owner: uid } : {}) }; await (await getDb()).put('conversations', c); return c }
const visible = (c: Conversation) => !c.owner || c.owner === useAuth.getState().user?.uid
export const listConversations = async () => (await (await getDb()).getAll('conversations')).filter(visible).sort((a, b) => b.updatedAt - a.updatedAt)
export const getConversation = async (id: string) => { const c = await (await getDb()).get('conversations', id); return c && visible(c) ? c : undefined }
/** Changes details of a conversation without moving it to the top of the list. */
export const patchConversation = async (id: string, p: Partial<Conversation>) => { const c = await getConversation(id); if (!c) return undefined; const row = { ...c, ...p }; for (const k of Object.keys(p) as (keyof Conversation)[]) if (p[k] === undefined) delete row[k]; await (await getDb()).put('conversations', row); return row }
export const touchConversation = async (id: string, title?: string) => { const db = await getDb(); const c = await db.get('conversations', id); if (c) await db.put('conversations', { ...c, updatedAt: Date.now(), title: c.titleEdited ? c.title : title ?? c.title }) }
/** Two messages never share a moment, or a question and its answer could come back the other way round. */
let lastAt = 0; const moment = () => (lastAt = Math.max(Date.now(), lastAt + 1))
export const saveMessage = async (m: Omit<ChatMessage, 'id' | 'at'> & Partial<ChatMessage>): Promise<ChatMessage> => { const row: ChatMessage = { id: newId(), at: moment(), ...m }; await (await getDb()).put('messages', row); return row }
export const updateMessage = async (row: ChatMessage) => { await (await getDb()).put('messages', row) }
export const listMessages = async (conversationId: string) => (await (await getDb()).getAllFromIndex('messages', 'byConv', conversationId)).sort((a, b) => a.at - b.at)
export const deleteMessage = async (id: string) => { await (await getDb()).delete('messages', id) }
export async function deleteConversation(id: string) {
  await removeFilesOf(id)
  const db = await getDb(); const tx = db.transaction(['conversations', 'messages'], 'readwrite')
  for (const k of await tx.objectStore('messages').index('byConv').getAllKeys(id)) tx.objectStore('messages').delete(k)
  tx.objectStore('conversations').delete(id); await tx.done
  await (await getDb()).delete('agentContext', `ctx:${id}`)
}
/** Every conversation this account can see. Another account's chats on a shared device are not touched. */
export async function clearAllConversations() { for (const c of await listConversations()) await deleteConversation(c.id) }

export const logAction = async (l: Omit<AgentActionLog, 'id' | 'at'>) => { const row: AgentActionLog = { id: newId(), at: Date.now(), ...l }; await (await getDb()).put('agentActions', row); return row }
export const listActionLog = async (limit = 50) => (await (await getDb()).getAll('agentActions')).sort((a, b) => b.at - a.at).slice(0, limit)

export const getContextRow = async <T,>(key: string): Promise<T | undefined> => ((await (await getDb()).get('agentContext', key))?.value as T | undefined)
export const putContextRow = async (key: string, value: unknown) => { const r: AgentContextRow = { key, value, updatedAt: Date.now() }; await (await getDb()).put('agentContext', r) }
export const clearContextRows = async () => { await (await getDb()).clear('agentContext') }

export const listWorkflows = async () => (await (await getDb()).getAll('workflows')).sort((a, b) => b.createdAt - a.createdAt)
export const putWorkflow = async (w: Workflow) => { await (await getDb()).put('workflows', w) }
export const deleteWorkflowRow = async (id: string) => { await (await getDb()).delete('workflows', id) }
export const listRuns = async (workflowId?: string) => { const db = await getDb(); const rows = workflowId ? await db.getAllFromIndex('workflowRuns', 'byWorkflow', workflowId) : await db.getAll('workflowRuns'); return rows.sort((a, b) => b.startedAt - a.startedAt) }
export const getRun = async (id: string) => (await getDb()).get('workflowRuns', id)
export const putRun = async (r: WorkflowRun) => { await (await getDb()).put('workflowRuns', r) }
export const deleteRunsFor = async (workflowId: string) => { const db = await getDb(); for (const k of await db.getAllKeysFromIndex('workflowRuns', 'byWorkflow', workflowId)) await db.delete('workflowRuns', k) }
