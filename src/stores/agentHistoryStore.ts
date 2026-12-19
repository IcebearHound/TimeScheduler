import { create } from 'zustand'
import { z } from 'zod'
import { reasoningEfforts } from '../integrations/aiPresets'
import { agentChoicesSchema } from '../integrations/agentChoices'
import { generatedFileSchema } from '../integrations/agentArtifacts'

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']), text: z.string(), choices: agentChoicesSchema.optional(),
  ids: z.array(z.string()).optional(), files: z.array(z.string()).optional(), generatedFiles: z.array(generatedFileSchema).optional(),
  source: z.enum(['local', 'model', 'chat']).optional(), at: z.string().optional(), help: z.boolean().optional(),
  status: z.enum(['failed', 'cancelled', 'preview', 'discarded', 'applied', 'undone']).optional(),
  receipt: z.string().optional(),
})
const threadSchema = z.object({
  id: z.string(), title: z.string(), createdAt: z.string(), updatedAt: z.string(), messages: z.array(messageSchema), draft: z.string(),
  profileId: z.string().optional(), model: z.string().optional(), reasoningEffort: z.enum(reasoningEfforts).optional(),
  localOnly: z.boolean().optional(), omitCalendar: z.boolean().optional(),
})
const historySchema = z.object({ version: z.literal(1), activeId: z.string(), threads: z.array(threadSchema) })
const threadMetadata = threadSchema.omit({ messages: true })
export type AgentMessage = z.infer<typeof messageSchema>
export type AgentThread = z.infer<typeof threadSchema>
export const agentHistoryKey = 'time-scheduler-agent-history-v1'
const freshThread = (): AgentThread => { const stamp = new Date().toISOString(); return { id: crypto.randomUUID(), title: '新对话', createdAt: stamp, updatedAt: stamp, messages: [], draft: '' } }
type HistoryState = {
  threads: AgentThread[]; activeId: string; storageError: string
  createThread: () => string; selectThread: (id: string) => void; deleteThread: (id: string) => void
  renameThread: (id: string, title: string) => void
  updateThread: (id: string, changes: Partial<Pick<AgentThread, 'draft' | 'profileId' | 'model' | 'reasoningEffort' | 'localOnly' | 'omitCalendar'>>) => void
  append: (id: string, message: AgentMessage) => void
  mark: (id: string, index: number, status: AgentMessage['status'], changes?: Pick<AgentMessage, 'ids' | 'receipt'>) => void
}
export function createAgentHistoryStore(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined) {
  let threads: AgentThread[] = [], activeId = '', storageError = ''
  try {
    const raw = storage?.getItem(agentHistoryKey)
    if (raw) { const saved = historySchema.parse(JSON.parse(raw)); threads = saved.threads; activeId = saved.activeId }
  } catch { storageError = '历史记录无法读取；原始记录尚未覆盖。新消息只保留在本次页面中，请先备份浏览器数据。' }
  const unreadable = !!storageError
  if (!threads.length) threads = [freshThread()]
  if (!threads.some(t => t.id === activeId)) activeId = threads[0].id
  // Drafts change on every keystroke. Reuse validated, immutable message lists
  // instead of parsing all generated Excel files again on every draft change.
  const checked = new WeakMap<AgentMessage[], AgentMessage[]>()
  const serializeThread = (thread: AgentThread) => {
    let messages = checked.get(thread.messages)
    if (!messages) {
      messages = threadSchema.shape.messages.parse(thread.messages)
      checked.set(thread.messages, messages)
    }
    return { ...threadMetadata.parse(thread), messages }
  }
  return create<HistoryState>((set, get) => {
    const commit = (changes: Partial<HistoryState>) => {
      set(changes)
      if (unreadable) return
      try {
        if (!storage) throw Error('storage unavailable')
        // Only conversation content and selection are persisted, never credentials,
        // raw uploads, fetched web pages or executable pending action proposals.
        const state = get()
        storage.setItem(agentHistoryKey, JSON.stringify({ version: 1, activeId: state.activeId, threads: state.threads.map(serializeThread) }))
        if (state.storageError) set({ storageError: '' })
      } catch { set({ storageError: '历史记录保存失败，可能存储空间已满。当前内容仍在页面中，请删除不需要的对话后重试。' }) }
    }
    return { threads, activeId, storageError,
      createThread: () => {
        const current = get().threads.find(t => t.id === get().activeId)
        if (current && !current.messages.length && !current.draft.trim()) return current.id
        const thread = { ...freshThread(), localOnly: current?.localOnly, omitCalendar: current?.omitCalendar }
        commit({ threads: [thread, ...get().threads], activeId: thread.id }); return thread.id
      },
      selectThread: id => { if (get().threads.some(t => t.id === id)) commit({ activeId: id }) },
      deleteThread: id => { let remaining = get().threads.filter(t => t.id !== id); if (!remaining.length) remaining = [freshThread()]; commit({ threads: remaining, activeId: get().activeId === id ? remaining[0].id : get().activeId }) },
      renameThread: (id, title) => { if (title.trim()) commit({ threads: get().threads.map(t => t.id === id ? { ...t, title: title.trim().slice(0, 80) } : t) }) },
      updateThread: (id, changes) => commit({ threads: get().threads.map(t => t.id === id ? {
        ...t, ...changes, updatedAt: changes.draft !== undefined ? new Date().toISOString() : t.updatedAt,
      } : t) }),
      append: (id, message) => {
        const at = new Date().toISOString()
        commit({ threads: get().threads.map(t => t.id === id ? {
          ...t, title: !t.messages.length && t.title === '新对话' && message.role === 'user' ? message.text.slice(0, 32) : t.title,
          updatedAt: at, messages: [...t.messages, { ...message, at }],
        } : t) })
      },
      mark: (id, index, status, changes) => commit({ threads: get().threads.map(t => t.id === id ? {
        ...t, updatedAt: new Date().toISOString(), messages: t.messages.map((m, i) => i === index ? { ...m, status, ...changes } : m),
      } : t) }),
    }
  })
}
let storage: Storage | undefined
try { storage = globalThis.localStorage } catch {}
export default createAgentHistoryStore(storage)
