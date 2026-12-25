/** Files in a chat: answering from them, and making or changing documents. */
import { z } from 'zod'
import { answerAsk, change, create, exists, fill, listing } from '@/files/work'
import { defineAction } from './types'

const ids = z.array(z.string().max(80)).max(20)
const made = (_p: unknown, r: { data?: unknown }) => { const id = (r.data as { id?: string } | undefined)?.id; return id ? exists(id) : true }      // no id: a question back, nothing was claimed
export const FILE_ACTIONS = [
  defineAction({ name: 'askFiles', group: 'application', risk: 'low', description: 'Summarise, explain, compare or answer a question from the files in this chat (or in an earlier chat when asked about one).', schema: z.object({ request: z.string().max(4000), files: ids.optional(), use: ids.optional() }), run: (p) => answerAsk(p.request, p.files, p.use) }),
  defineAction({ name: 'createDocument', group: 'application', risk: 'low', description: 'Create a document file in this chat.', schema: z.object({ request: z.string().max(4000), title: z.string().max(120).optional(), /** Markdown. */ content: z.string().max(60_000).optional(), format: z.enum(['pdf', 'docx', 'xlsx', 'csv', 'pptx', 'md', 'txt']).optional() }), run: (p) => create(p.request, p), verify: made }),
  defineAction({ name: 'reviseDocument', group: 'application', risk: 'low', description: 'Change the document made in this chat.', schema: z.object({ request: z.string().max(8000).optional(), answer: z.string().max(8000).optional() }).refine((p) => p.request || p.answer, 'Say what to change.'), run: (p) => (p.answer ? fill(p.answer) : change(p.request!)), verify: made }),
  defineAction({ name: 'listChatFiles', group: 'application', risk: 'low', description: 'List the files in this chat.', schema: z.object({}), run: () => listing() }),
]
