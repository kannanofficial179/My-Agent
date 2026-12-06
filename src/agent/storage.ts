import { getDb } from '@/db/db'
import type { AgentActionLog, AgentContextRow, ChatMessage, Conversation, Workflow, WorkflowRun } from '@/db/types'
import { newId } from '@/lib/game'

export const newConversation = async (title = 'New conversation'): Promise<Conversation> => { const c: Conversation = { id: newId(), title, createdAt: Date.now(), updatedAt: Date.now() }; await (await getDb()).put('conversations', c); return c }
export const listConversations = async () => (await (await getDb()).getAll('conversations')).sort((a, b) => b.updatedAt - a.updatedAt)
export const touchConversation = async (id: string, title?: string) => { const db = await getDb(); const c = await db.get('conversations', id); if (c) await db.put('conversations', { ...c, updatedAt: Date.now(), title: title ?? c.title }) }
export const saveMessage = async (m: Omit<ChatMessage, 'id' | 'at'> & Partial<ChatMessage>): Promise<ChatMessage> => { const row: ChatMessage = { id: newId(), at: Date.now(), ...m }; await (await getDb()).put('messages', row); return row }
export const updateMessage = async (row: ChatMessage) => { await (await getDb()).put('messages', row) }
export const listMessages = async (conversationId: string) => (await (await getDb()).getAllFromIndex('messages', 'byConv', conversationId)).sort((a, b) => a.at - b.at)
export async function deleteConversation(id: string) {
  const db = await getDb(); const tx = db.transaction(['conversations', 'messages'], 'readwrite')
  for (const k of await tx.objectStore('messages').index('byConv').getAllKeys(id)) tx.objectStore('messages').delete(k)
  tx.objectStore('conversations').delete(id); await tx.done
}
export async function clearAllConversations() { const db = await getDb(); const tx = db.transaction(['conversations', 'messages'], 'readwrite'); await tx.objectStore('conversations').clear(); await tx.objectStore('messages').clear(); await tx.done }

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
