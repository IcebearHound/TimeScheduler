import { useEffect, useRef, useState } from 'react'
import { ZodError } from 'zod'
import useAgentHistory, { type AgentMessage } from '../../stores/agentHistoryStore'
import useEventStore from '../../stores/eventStore'
import useEventGroupStore from '../../stores/eventGroupStore'
import useLayoutStore from '../../stores/layoutStore'
import useUIStore from '../../stores/uiStore'
import { applyActions, captureArchive } from '../../integrations/archive'
import { snapshotRevision, type Action, type Snapshot } from '../../integrations/contracts'
import { setCourseTaskStatusActions } from '../../integrations/courseTasks'
import { requestBrowserAgent } from '../../integrations/browserAI'
import { agentInstruction, emptyCalendar } from '../../integrations/agentContext'
import { extractAgentChoices } from '../../integrations/agentChoices'
import { attachmentsSchema, type AgentAttachment } from '../../integrations/attachments'
import type { AgentWebPage } from '../../integrations/agentArtifacts'
import { readAgentFile } from '../../utils/agentFiles'
import { readAgentWebPage, requestedWebLinks } from '../../utils/agentWeb'
import { createStudyEvent, localRequest, preparationLabel, preparationPlan, type Plan, type Preparation } from '../../utils/agentLocal'
import { prepareActions, type Proposal } from '../../utils/agentReview'
import type { Slot } from '../../utils/availability'
import { navigateToEvent } from '../../utils/navigation'
import { useAgentModels } from './useAgentModels'

type RequestError = { message: string; retry?: string; configure?: boolean }
type Page = 'chat' | 'history' | 'settings' | Plan

function locate(id: string, closeMobile = true) {
  const ui = useUIStore.getState()
  if (!ui.isAgentOpen || !useEventStore.getState().events.has(id)) return
  navigateToEvent(id)
  ui.setRightPanelExpanded(false)
  if (closeMobile && useLayoutStore.getState().isMobile) {
    ui.setIsRightPanelOpen(false)
    ui.setIsAgentOpen(false)
  }
}

function showTarget(proposal: Proposal) {
  const ui = useUIStore.getState()
  if (!ui.isAgentOpen) return
  const a = proposal.actions.find(a => a.op !== 'create_chain')
  if (a?.op === 'create_event') ui.setCurrentDate(new Date(a.event.startTime))
  else if (a?.op === 'update_event' || a?.op === 'delete_event') locate(a.id, false)
  else if (a?.op === 'set_course_task_rules') {
    const first = proposal.snapshot.events.find(e => e.chainId === a.id)
    if (first) locate(first.id, false)
  }
}

function undoPoint() {
  const { events, eventChains, eventTypes, semesterStartDate, undoStack } = useEventStore.getState()
  const { groups, groupOrder, activeGroupId } = useEventGroupStore.getState()
  return { events, eventChains, eventTypes, semesterStartDate, undoStack, groups, groupOrder, activeGroupId }
}

function receipt(actions: Action[], total: number) {
  const labels = { create_event: '新增', update_event: '修改', delete_event: '删除', create_chain: '新建事件链', set_course_task_rules: '修改规则' }
  const counts = new Map<string, number>()
  for (const { op } of actions) counts.set(labels[op], (counts.get(labels[op]) ?? 0) + 1)
  if (total !== actions.length) counts.set('未选', total - actions.length)
  return [...counts].map(([label, count]) => `${label} ${count} 项`).join(' · ')
}

function explain(error: unknown) {
  if (error instanceof ZodError) return '回复中的日程或文件格式不完整，请补充时间、名称等信息后重试。'
  return error instanceof Error ? error.message : '操作失败，请重试。'
}

export function useAgentSession() {
  const history = useAgentHistory()
  const active = history.threads.find(t => t.id === history.activeId)!
  const models = useAgentModels(active)
  const [page, setPage] = useState<Page>('chat')
  const [attachments, setAttachments] = useState<AgentAttachment[]>([])
  const [pages, setPages] = useState<AgentWebPage[]>([])
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [undo, setUndo] = useState<{ point: ReturnType<typeof undoPoint>; threadId: string; index: number }>()
  const saved = undo?.point
  const undoValid = useEventStore(s => !!saved && s.undoStack === saved.undoStack && s.events === saved.events &&
    s.eventTypes === saved.eventTypes && s.eventChains === saved.eventChains && s.semesterStartDate === saved.semesterStartDate)
  const groupsValid = useEventGroupStore(s => !!saved && s.groups === saved.groups && s.groupOrder === saved.groupOrder && s.activeGroupId === saved.activeGroupId)
  const [error, setError] = useState<RequestError | null>(null)
  const [stage, setStage] = useState('')
  const [generating, setGenerating] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const locked = useRef(false)
  const busy = !!stage
  const setDraft = (draft: string) => history.updateThread(active.id, { draft })
  const append = (m: AgentMessage) => history.append(active.id, m)
  const markLast = (status: AgentMessage['status']) => history.mark(active.id, active.messages.length - 1, status)
  const configure = () => setPage('settings')
  const chat = () => setPage('chat')
  const fail = (message: string) => setError({ message })
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => { if (!undoValid || !groupsValid) setUndo(undefined) }, [undoValid, groupsValid])

  const resetTransient = () => {
    setAttachments([]); setPages([]); setProposal(null); setError(null)
  }
  const switchThread = (id?: string) => {
    if (locked.current) return
    const next = id || history.createThread()
    if (next !== active.id) {
      if (id) history.selectThread(id)
      resetTransient()
    }
    chat()
  }
  const deleteThread = (id: string) => {
    if (locked.current) return
    if (id === active.id) resetTransient()
    if (id === undo?.threadId) setUndo(undefined)
    history.deleteThread(id)
  }

  const run = async (label: string, fn: () => Promise<void>) => {
    if (locked.current) return
    locked.current = true
    setStage(label); setError(null)
    try { await fn() }
    catch (e) { fail(explain(e)) }
    finally { locked.current = false; setStage('') }
  }
  const upload = (files: File[]) => run('正在读取附件…', async () => {
    if (!files.length) return
    const retained = attachments.filter(a => !files.some(f => f.name === a.name))
    if (retained.length + files.length > 5) throw new Error('最多附带 5 个文件，请先移除部分附件')
    const checked = attachmentsSchema.safeParse([...retained, ...await Promise.all(files.map(readAgentFile))])
    if (!checked.success) throw new Error(checked.error.issues[0]?.message || '附件过大，请分批发送')
    setAttachments(checked.data)
  })

  const discard = () => {
    if (proposal) markLast('discarded')
    setProposal(null); setError(null)
  }
  const preview = async (snapshot: Snapshot, actions: Action[], question: string, text: string, preparation?: Preparation) => {
    const next = { snapshot, actions: prepareActions(actions), revision: await snapshotRevision(snapshot), preparation }
    discard()
    append({ role: 'user', source: 'local', text: question })
    append({ role: 'assistant', source: 'local', text, status: 'preview' })
    setProposal(next); showTarget(next); chat()
  }
  const plan = (title = '自习') => setPage({ date: new Date(), minutes: 60, period: '不限', title })
  const planSlots = (title: string, slots: Slot[]) => run('正在核对空档…', async () => {
    if (typeof page !== 'object' || !slots.length) return
    const moving = page.moving?.id
    const target = page.preparation
    const snapshot = captureArchive()
    if (target) {
      const task = snapshot.events.find(e => e.id === target.task.id)
      if (!task || JSON.stringify(task) !== JSON.stringify(target.task)) throw new Error('原任务已变更或删除，请返回对话重新选择。')
      const current = preparationPlan(snapshot, task, new Date()).preparation
      if (+current.until !== +target.until || slots.some(s => s.end > target.until)) throw new Error('准备时间必须在任务截止或开考之前。')
    }
    if (slots.some(s => s.start < new Date() || snapshot.events.some(e => e.id !== moving && new Date(e.startTime) < s.end && new Date(e.endTime) > s.start))) {
      throw new Error('所选时段已不可用，请重新选择空档。')
    }
    const item = snapshot.events.find(e => e.id === moving)
    if (moving && JSON.stringify(page.moving) !== JSON.stringify(item)) throw new Error('原日程已变更或删除，请返回对话重新选择。')
    const actions: Action[] = slots.map(s => moving
      ? { op: 'update_event', id: moving, changes: { startTime: s.start.toISOString(), endTime: s.end.toISOString() } }
      : createStudyEvent(snapshot, title, s.start, s.end))
    await preview(snapshot, actions, page.prompt || (item ? `为「${item.name}」改期` : `安排 ${slots.length} 次「${title}」`),
      target ? `「${target.task.name}」${preparationLabel(target)}。只新增准备时间，原日程不变。` : '已避开现有日程，请核对时间。', target)
    if (page.prompt && active.draft.trim() === page.prompt) setDraft('')
  })
  const eventAction = (id: string, operation: 'move' | 'done' | 'delete' | 'prepare') => run('正在准备预览…', async () => {
    const snapshot = captureArchive()
    const e = snapshot.events.find(e => e.id === id)
    if (!e) throw new Error('这项日程已删除。')
    if (operation === 'prepare') {
      setPage(preparationPlan(snapshot, e, new Date()))
    } else if (operation === 'move') {
      const minutes = (Date.parse(e.endTime) - Date.parse(e.startTime)) / 60000
      if (minutes > 840 || !Number.isInteger(minutes)) throw new Error('这个时长不适合按空档改期，请在日历中编辑。')
      setPage({ title: e.name, minutes, date: new Date(Math.max(Date.now(), Date.parse(e.startTime))), period: '不限', moving: e })
    } else if (operation === 'delete') {
      await preview(snapshot, [{ op: 'delete_event', id }], `删除「${e.name}」`, '只会删除下面这项日程。')
    } else {
      await preview(snapshot, setCourseTaskStatusActions(snapshot, id, true), `将「${e.name}」标为完成`, '只更新这项任务的完成状态。')
    }
  })

  const apply = (actions: Action[]) => run('正在保存到日程…', async () => {
    if (!proposal || !actions.length) return
    const target = proposal.preparation
    if (target && actions.some(a => a.op !== 'create_event' || Date.parse(a.event.startTime) < Date.now() || Date.parse(a.event.endTime) > +target.until)) {
      throw new Error('准备时间已过或超出截止范围，请调整预览后再确认。')
    }
    const { snapshot } = await applyActions(actions, proposal.revision, proposal.snapshot)
    const current = new Set(snapshot.events.map(e => e.id))
    const ids = [...new Set(actions.flatMap(a => (a.op === 'create_event' || a.op === 'update_event') && a.id && current.has(a.id) ? [a.id] : []))]
    const ui = useUIStore.getState()
    if (ui.selectedEventId && !current.has(ui.selectedEventId)) ui.setSelectedEvent(undefined)
    const index = active.messages.length - 1
    history.mark(active.id, index, 'applied', { ids, receipt: receipt(actions, proposal.actions.length) })
    setProposal(null)
    setUndo({ point: undoPoint(), threadId: active.id, index })
    if (ids.length) locate(ids[0], active.messages[index]?.source !== 'local')
  })
  const undoLast = () => {
    if (!undo || undo.threadId !== active.id || locked.current) return
    const current = undoPoint()
    if (!Object.keys(current).every(k => current[k as keyof typeof current] === undo.point[k as keyof typeof current])) return
    useEventStore.getState().undo()
    const ui = useUIStore.getState()
    if (ui.selectedEventId && !useEventStore.getState().events.has(ui.selectedEventId)) ui.setSelectedEvent(undefined)
    setUndo(undefined)
    history.mark(active.id, undo.index, 'undone', { ids: [] })
  }

  const sendLocal = (text: string, clearDraft = false) => run('正在查询日程…', async () => {
    const snapshot = captureArchive()
    const result = localRequest(snapshot, text, new Date())
    if (result.type === 'plan') { setPage({ ...result.plan, prompt: clearDraft ? text : undefined }); return }
    if (result.type === 'import') {
      useUIStore.getState().setIsImportDialogOpen(true)
      if (clearDraft) setDraft('')
      return
    }
    if (result.actions) await preview(snapshot, result.actions, text, result.text)
    else {
      discard()
      append({ role: 'user', text, source: 'local' })
      append({ role: 'assistant', source: 'local', text: result.text, ids: result.ids, help: result.help })
    }
    if (clearDraft) setDraft('')
  })

  const send = async (answer?: string) => {
    if (locked.current || models.loading) return
    const text = (answer ?? active.draft).trim() || (attachments.length ? '请先概述附件内容，再询问我希望如何处理。' : '')
    if (!text) return
    const { profile, selection, configs } = models
    if (models.local || !profile) {
      if (attachments.length) { configure(); return }
      return sendLocal(text, answer === undefined)
    }
    if (!selection.model.trim()) { fail('请选择模型或填写模型名称。'); return }
    await run('Agent 正在处理…', async () => {
      const links = requestedWebLinks(text)
      if (links.length > 3) throw new Error('每次最多读取 3 个网页链接，请分批发送')
      const now = new Date()
      const source = active.omitCalendar ? 'chat' : 'model'
      const instruction = agentInstruction(active.messages, text, !!active.omitCalendar, now)
      const snapshot = active.omitCalendar ? emptyCalendar(now) : captureArchive()
      const request = new AbortController()
      controller.current = request
      setGenerating(true)
      discard()
      if (answer === undefined || active.draft.trim() === text) setDraft('')
      append({ role: 'user', text, source, files: attachments.map(a => a.name) })
      const timer = setTimeout(() => request.abort(new DOMException('超时', 'TimeoutError')), selection.reasoningEffort ? 180000 : 90000)
      try {
        let web = pages
        if (links.length) {
          setStage('正在读取网页…')
          web = await Promise.all(links.map(url => readAgentWebPage(url, request.signal, configs.readerApiKey)))
          request.signal.throwIfAborted()
          setPages(web)
        }
        setStage('Agent 正在处理…')
        const result = await requestBrowserAgent({ ...profile, ...selection, model: selection.model.trim() }, instruction, snapshot, request.signal, attachments, web)
        request.signal.throwIfAborted()
        if (active.omitCalendar && (result.intent === 'edit' || result.intent === 'import')) throw new Error('仅对话模式不修改日程。请先在模型菜单中开启「附带日程」。')
        const reply = extractAgentChoices(result.message + (result.question ? '\n\n' + result.question : ''), result.choices)
        const next = result.intent === 'edit' ? { snapshot, revision: result.revision, actions: prepareActions(result.actions) } : null
        append({ role: 'assistant', source, text: reply.text, choices: reply.choices, ids: result.eventIds, generatedFiles: result.files, status: next ? 'preview' : undefined })
        if (next) { setProposal(next); showTarget(next) }
        if (result.intent === 'query' && result.eventIds.length) locate(result.eventIds[0])
        const ui = useUIStore.getState()
        if (result.intent === 'import' && ui.isAgentOpen) ui.setIsImportDialogOpen(true)
      } catch (e) {
        const cancelled = request.signal.aborted
        const message = cancelled ? (request.signal.reason?.name === 'TimeoutError' ? '请求超时，请重试。' : '请求已取消') : explain(e)
        history.mark(active.id, active.messages.length, cancelled ? 'cancelled' : 'failed')
        const draft = useAgentHistory.getState().threads.find(t => t.id === active.id)?.draft
        if (!draft) setDraft(text)
        setError({ message, retry: text, configure: /API|网络|模型|额度|权限/.test(message) })
      } finally {
        clearTimeout(timer); controller.current = null; setGenerating(false)
      }
    })
  }

  return {
    active, history, page, models, attachments, pages, proposal, error, busy, stage, generating,
    undoIndex: undoValid && groupsValid && undo?.threadId === active.id ? undo.index : undefined,
    setPage, chat, configure, setDraft, switchThread, deleteThread,
    send, sendLocal, apply, undoLast, discard, plan, planSlots, eventAction, locate, upload, fail,
    cancel: () => controller.current?.abort(), clearError: () => setError(null),
    removeAttachment: (index: number) => setAttachments(attachments.filter((_, i) => i !== index)),
    clearPages: () => setPages([]),
  }
}
export type AgentSession = ReturnType<typeof useAgentSession>
