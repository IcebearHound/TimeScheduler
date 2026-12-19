import type { AgentMessage } from '../stores/agentHistoryStore'
import type { Snapshot } from './contracts'
import { localTimeZone } from '../utils/currentTime'

/** Do not even capture the user's archive in chat-only mode. */
export function emptyCalendar(now: Date): Snapshot {
  return { version: 1, semesterStartDate: now.toISOString(), events: [], eventChains: [], eventTypes: [], groups: [], groupOrder: [], activeGroupId: '' }
}

/** The transport limit includes JSON, not just the visible prompt. Never truncate
 * the user's current instruction (in particular, URLs or a final constraint). */
export function agentInstruction(messages: AgentMessage[], instruction: string, omitCalendar: boolean, now: Date) {
  const base = { timezone: localTimeZone(), localTime: now.toString(), instruction,
    ...(omitCalendar ? { scope: '仅对话。用户未共享日程，不得查询、修改存档或声称日程为空。' } : {}) }
  const conversation: object[] = []
  const encode = () => JSON.stringify({ ...base, conversation })
  if (encode().length > 20000) throw new Error('这条消息太长，请分成几条发送。')
  for (let i = messages.length - 1; i >= 0 && conversation.length < 12; i--) {
    const m = messages[i]
    // Pre-upgrade messages were all calendar-backed model conversations.
    if ((m.source ?? 'model') !== (omitCalendar ? 'chat' : 'model')) continue
    if (m.status === 'failed' || m.status === 'cancelled') continue
    conversation.unshift({
      role: m.role, text: m.text, choices: m.choices, files: m.files,
      ids: omitCalendar ? undefined : m.ids,
      generatedFileNames: m.generatedFiles?.map(f => f.name),
      ...(m.status && { status: m.status === 'applied' ? '用户已确认' : m.status === 'undone' ? '已撤销' : '未应用', receipt: m.receipt }),
    })
    if (encode().length > 20000) { conversation.shift(); break }
  }
  return encode()
}
