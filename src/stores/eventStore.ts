/**
 * 事件管理状态存储 - 含撤销/重做、剪贴板、拖拽支持
 */
import { create } from 'zustand'
import { persistence, validateStoredEntries } from './persistenceStore'
import { subscribeWithSelector } from 'zustand/middleware'
import { Event, EventChain, EventConflict, Reminder, ReminderTime, EventType, BatchRule, PropertyField, EventGroup } from '../types/event'
import { generateId } from '../utils/idGenerator'
import { getConflictingEvents } from '../utils/eventUtils'
import { executeCreateRule, executeModifyRule } from '../utils/batchRuleUtils'
import useEventGroupStore from './eventGroupStore'
import { debugLog } from '../utils/debugStore'
import { ensureDefaultTaskTypes, migrateLegacyReports, migrateReportNumberAnchors } from '../utils/defaultTaskTypes'
import { completionProperties, courseTaskKind } from '../utils/courseTasks'

interface HistoryEntry {
  semesterStartDate: Date
  events: [string, Event][]
  eventChains: [string, EventChain][]
  eventTypes: [string, EventType][]
  groups: [string, EventGroup][]
  groupOrder: string[]
  activeGroupId: string
  action: string
  affected?: Array<{ type: 'event' | 'chain' | 'group' | 'type'; id: string; name: string }>
}

function collectGroupState(): { groups: [string, EventGroup][]; groupOrder: string[]; activeGroupId: string } {
  const gs = useEventGroupStore.getState()
  return {
    groups: Array.from(gs.groups.entries()),
    groupOrder: [...gs.groupOrder],
    activeGroupId: gs.activeGroupId,
  }
}

function applyGroupState(entry: HistoryEntry) {
  const gs = useEventGroupStore.getState()
  useEventGroupStore.setState({
    groups: new Map(entry.groups),
    groupOrder: entry.groupOrder,
    activeGroupId: entry.activeGroupId,
  })
  gs.save()
}

interface EventStore {
  events: Map<string, Event>
  eventChains: Map<string, EventChain>
  eventTypes: Map<string, EventType>
  semesterStartDate: Date

  clipboardEvent: Event | null
  clipboardAction: 'copy' | 'cut' | null
  copyEvent: (eventId: string) => void
  cutEvent: (eventId: string) => void
  pasteEvent: (startTime?: Date) => Event | null

  undoStack: HistoryEntry[]
  redoStack: HistoryEntry[]
  canUndo: boolean
  canRedo: boolean
  undo: () => void
  redo: () => void
  pushHistory: (action?: string, affected?: Array<{ type: 'event' | 'chain' | 'group' | 'type'; id: string; name: string }>) => void
  lastUndoAction: string
  lastRedoAction: string
  lastAffected?: Array<{ type: 'event' | 'chain' | 'group' | 'type'; id: string; name: string }>
  setLastAction: (action: string) => void

  addEvent: (event: Omit<Event, 'id' | 'createdAt' | 'updatedAt'>, options?: { groupId?: string }) => Event
  updateEvent: (id: string, updates: Partial<Event>) => void
  orderEventPriorities: (ids: string[]) => void
  setCourseTaskCompleted: (id: string, completed: boolean) => void
  deleteEvent: (id: string) => void
  deleteEvents: (ids: string[]) => void
  getEvent: (id: string) => Event | undefined
  getEventsByChain: (chainId: string) => Event[]
  getEventsByType: (typeId: string) => Event[]
  getEventsByDateRange: (startDate: Date, endDate: Date) => Event[]
  getAllEvents: () => Event[]
  moveEvent: (eventId: string, newStartTime: Date, newEndTime: Date) => void

  addEventChain: (chain: Omit<EventChain, 'id' | 'createdAt' | 'updatedAt'>) => EventChain
  updateEventChain: (id: string, updates: Partial<EventChain>) => void
  deleteEventChain: (id: string) => void
  deleteEventChains: (ids: string[]) => void
  mergeEventChains: (targetId: string, sourceIds: string[]) => void
  getEventChain: (id: string) => EventChain | undefined
  getAllEventChains: () => EventChain[]
  executeBatchRule: (chainId: string, ruleId: string) => void
  applyAllBatchRules: (chainId: string) => void
  setSemesterStartDate: (date: Date) => void
  togglePinEvent: (eventId: string) => void
  reorderTodo: (eventIds: string[], move?: { id: string; pinned: boolean; isHighlight?: boolean }) => void
  toggleChainIncludeInTodo: (chainId: string) => void

  addEventType: (type: Omit<EventType, 'id'>) => EventType
  updateEventType: (id: string, updates: Partial<EventType>) => void
  deleteEventType: (id: string) => void
  deleteEventTypes: (ids: string[]) => void
  getEventType: (id: string) => EventType | undefined
  getAllEventTypes: () => EventType[]

  detectConflicts: (events?: Event[]) => EventConflict[]

  save: () => void
  load: () => void
  clear: () => void
  loadDefaultData: () => void
}

function removeGroupReferences(eventIds: Set<string>, chainIds = new Set<string>()) {
  useEventGroupStore.setState(state => ({ groups: new Map([...state.groups].map(([id, group]) => [id, {
    ...group, eventIds: group.eventIds.filter(id => !eventIds.has(id)), eventChainIds: group.eventChainIds.filter(id => !chainIds.has(id)),
  }])) }))
  useEventGroupStore.getState().save()
}

function attachEventToGroup(groupId: string, eventId: string) {
  const group = useEventGroupStore.getState().groups.get(groupId)
  if (!group || group.eventIds.includes(eventId)) return
  useEventGroupStore.setState(state => ({ groups: new Map(state.groups).set(groupId, { ...group, eventIds: [...group.eventIds, eventId], updatedAt: new Date() }) }))
  useEventGroupStore.getState().save()
}

function snapshot(state: EventStore, action: string): HistoryEntry {
  return {
    semesterStartDate: state.semesterStartDate,
    events: Array.from(state.events.entries()),
    eventChains: Array.from(state.eventChains.entries()),
    eventTypes: Array.from(state.eventTypes.entries()),
    ...collectGroupState(),
    action,
  }
}

function restore(entry: HistoryEntry): Partial<EventStore> {
  applyGroupState(entry)
  return {
    semesterStartDate: entry.semesterStartDate,
    events: new Map(entry.events),
    eventChains: new Map(entry.eventChains),
    eventTypes: new Map(entry.eventTypes),
  }
}

const useEventStore = create<EventStore>()(
  subscribeWithSelector((set, get) => ({
    events: new Map(),
    eventChains: new Map(),
    eventTypes: new Map(),
    semesterStartDate: new Date(2026, 7, 31),

    clipboardEvent: null,
    clipboardAction: null,
    undoStack: [],
    redoStack: [],
    canUndo: false,
    canRedo: false,
    lastUndoAction: '',
    lastRedoAction: '',
    lastAffected: undefined,
    setLastAction: (action) => set({ lastUndoAction: action }),

    pushHistory: (action, affected) => {
      const s = get()
      const a = action || s.lastUndoAction || '操作'
      set({
        undoStack: [...s.undoStack.slice(-49), { ...snapshot(s, a), affected }],
        redoStack: [],
        canUndo: true,
        canRedo: false,
        lastUndoAction: '',
      })
      debugLog({ type: 'pushHistory', action: a, affected, undoStackLen: get().undoStack.length, redoStackLen: get().redoStack.length })
    },

    undo: () => {
      const s = get()
      if (s.undoStack.length === 0) return
      const prev = s.undoStack[s.undoStack.length - 1]
      const redoEntry = { ...snapshot(s, prev.action), affected: prev.affected }
      set({
        ...restore(prev),
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack, redoEntry],
        canUndo: s.undoStack.length > 1,
        canRedo: true,
        lastRedoAction: prev.action,
        lastAffected: prev.affected,
      })
      get().save()
      debugLog({ type: 'undo', action: prev.action, affected: prev.affected, undoStackLen: get().undoStack.length, redoStackLen: get().redoStack.length })
    },

    redo: () => {
      const s = get()
      if (s.redoStack.length === 0) return
      const next = s.redoStack[s.redoStack.length - 1]
      const undoEntry = { ...snapshot(s, next.action), affected: next.affected }
      set({
        ...restore(next),
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack, undoEntry],
        canUndo: true,
        canRedo: s.redoStack.length > 1,
        lastUndoAction: next.action,
        lastAffected: next.affected,
      })
      get().save()
      debugLog({ type: 'redo', action: next.action, affected: next.affected, undoStackLen: get().undoStack.length, redoStackLen: get().redoStack.length })
    },

    copyEvent: (eventId) => {
      const event = get().events.get(eventId)
      if (event) set({ clipboardEvent: { ...event }, clipboardAction: 'copy' })
    },

    cutEvent: (eventId) => {
      const event = get().events.get(eventId)
      if (event) {
        set({ clipboardEvent: { ...event }, clipboardAction: 'cut' })
      }
    },

    pasteEvent: (startTime) => {
      const { clipboardEvent, clipboardAction } = get()
      if (!clipboardEvent) return null
      const ns = startTime ? new Date(startTime) : new Date(clipboardEvent.startTime)
      if (!Number.isFinite(+ns)) return null
      if (clipboardAction === 'cut') {
        const original = get().events.get(clipboardEvent.id)
        if (!original) { set({ clipboardEvent: null, clipboardAction: null }); return null }
        const end = new Date(+ns + +new Date(original.endTime) - +new Date(original.startTime))
        get().moveEvent(original.id, ns, end)
        set({ clipboardEvent: null, clipboardAction: null })
        return get().events.get(original.id)!
      }
      const newId = generateId('event')
      const dur = new Date(clipboardEvent.endTime).getTime() - new Date(clipboardEvent.startTime).getTime()
      const ne = new Date(ns.getTime() + dur)
      const groupId = useEventGroupStore.getState().ensureActiveGroup()
      get().pushHistory('粘贴事件', [{ type: 'event', id: newId, name: clipboardEvent.name }])
      const now = new Date()
      const pasted: Event = {
        ...clipboardEvent,
        chainId: get().eventChains.has(clipboardEvent.chainId) ? clipboardEvent.chainId : '',
        typeId: get().eventTypes.has(clipboardEvent.typeId) ? clipboardEvent.typeId : get().eventTypes.keys().next().value!,
        reminders: clipboardEvent.reminders.map(reminder => ({ ...reminder, id: generateId('reminder'), notified: false })),
        id: newId,
        name: `${clipboardEvent.name} (副本)`,
        startTime: ns,
        endTime: ne,
        createdAt: now,
        updatedAt: now,
      }
      set((s) => ({ events: new Map(s.events).set(newId, pasted) }))
      attachEventToGroup(groupId, newId)
      get().save()
      return pasted
    },

    addEvent: (eventData, options) => {
      const id = generateId('event')
      get().pushHistory('添加事件', [{ type: 'event', id, name: eventData.name }])
      let endTime = new Date(eventData.endTime)
      if (endTime <= new Date(eventData.startTime)) {
        endTime = new Date(new Date(eventData.startTime).getTime() + 50 * 60 * 1000)
      }
      const event: Event = {
        ...eventData,
        id,
        endTime,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
      set((s) => ({ events: new Map(s.events).set(event.id, event) }))
      if (options?.groupId) attachEventToGroup(options.groupId, id)
      get().save()
      return event
    },

    setCourseTaskCompleted: (id, completed) => {
      const s = get(), event = s.events.get(id)
      if (!event) throw new Error('该任务已删除')
      const kind = courseTaskKind(event, [...s.eventTypes.values()])
      if (!kind) throw new Error('该事件已不再是课程任务')
      const manual = kind === '实验课' || kind === '考试'
      if (event.properties.completed === String(completed) && (!manual || event.properties.classCompletionOverride === 'true')) return
      const now = new Date(), events = new Map(s.events).set(id, { ...event, properties: completionProperties(event, completed, now, manual), updatedAt: now })
      // Persist before publishing, so failed storage writes leave both history and state untouched.
      if (persistence.useStatus.getState().issues.eventStore?.kind === 'unreadable') throw new Error('原始存档已保护，请先在设置中恢复完整备份')
      try { localStorage.setItem('eventStore', JSON.stringify({ events: [...events], eventChains: [...s.eventChains], eventTypes: [...s.eventTypes], semesterStartDate: s.semesterStartDate.toISOString() })) }
      catch { throw new Error('无法保存到浏览器存档（空间不足或存储被禁用），完成状态未修改') }
      s.pushHistory('切换课程任务完成状态', [{ type: 'event', id, name: event.name }])
      set({ events })
    },

    updateEvent: (id, updates) => {
      const event = get().events.get(id)
      if (!event) return
      const start = new Date(updates.startTime ?? event.startTime), end = new Date(updates.endTime ?? event.endTime)
      if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start) return
      debugLog({ type: 'pushHistory', action: '修改事件', affected: [{ type: 'event', id, name: get().events.get(id)?.name || id }], undoStackLen: get().undoStack.length, redoStackLen: get().redoStack.length })
      get().pushHistory('修改事件', [{ type: 'event', id, name: get().events.get(id)?.name || id }])

      let merged = { ...event, ...updates, updatedAt: new Date() }

      // 当事件类型变更时，清理不属于新类型的属性
      if (updates.typeId && updates.typeId !== event.typeId) {
        const newType = get().eventTypes.get(updates.typeId)
        if (newType) {
          const validFields = new Set((newType.propertyFields || []).map(f => {
            const cnToEn: Record<string, string> = {
              '地点': 'location', '授课老师': 'teacher', '课序号': 'courseCode',
              '考试形式': 'examForm', '监考老师': 'supervisor',
              '实验指导老师': 'labTeacher', '实验内容': 'labContent',
            }
            const name = typeof f === 'string' ? f : f.name
            return cnToEn[name] || name
          }))
          const filtered: Record<string, string> = {}
          for (const [key, val] of Object.entries(merged.properties || {})) {
            if (validFields.has(key) || !['location', 'teacher', 'courseCode', 'examForm', 'supervisor', 'labTeacher', 'labContent'].includes(key)) {
              filtered[key] = val as string
            }
          }
          merged.properties = filtered as any
          if (event.properties.taskKind) {
            const oldCategory = get().eventTypes.get(event.typeId)?.category
            if (newType.category !== oldCategory) {
              if (newType.category === 'homework') merged.properties.taskKind = '作业'
              else if (newType.category === 'lab_report') merged.properties.taskKind = '实验报告'
              else if (newType.category === 'exam') merged.properties.taskKind = '考试'
              else if (newType.category === 'lab') merged.properties.taskKind = '实验课'
              else delete merged.properties.taskKind
            }
          }
        }
      }

      set((s) => ({ events: new Map(s.events).set(id, merged) }))
      get().save()
    },

    orderEventPriorities: (ids) => {
      const events = new Map(get().events), now = new Date()
      const ordered = [...new Set(ids)].flatMap(id => events.get(id) || [])
      if (ordered.length < 2) return
      get().pushHistory('调整重叠日程优先级', ordered.map(e => ({ type: 'event', id: e.id, name: e.name })))
      ordered.forEach((e, i) => events.set(e.id, { ...e, priority: ordered.length - i, updatedAt: now }))
      set({ events }); get().save()
    },

    deleteEvent: (id) => {
      if (!get().events.has(id)) return
      get().pushHistory('删除事件', [{ type: 'event', id, name: get().events.get(id)?.name || id }])
      removeGroupReferences(new Set([id]))
      set((s) => {
        const ne = new Map(s.events)
        ne.delete(id)
        return { events: ne }
      })
      get().save()
    },

    deleteEvents: (ids) => {
      if (ids.length === 0) return
      const evts = ids.map(id => get().events.get(id)).filter(Boolean) as Event[]
      get().pushHistory('批量删除事件', evts.map(e => ({ type: 'event' as const, id: e.id, name: e.name })))
      removeGroupReferences(new Set(ids))
      set((s) => {
        const ne = new Map(s.events)
        ids.forEach(id => ne.delete(id))
        return { events: ne }
      })
      get().save()
    },

    getEvent: (id) => get().events.get(id),

    getEventsByChain: (chainId) =>
      Array.from(get().events.values()).filter(e => e.chainId === chainId),

    getEventsByType: (typeId) =>
      Array.from(get().events.values()).filter(e => e.typeId === typeId),

    getEventsByDateRange: (startDate, endDate) =>
      Array.from(get().events.values()).filter(e => e.startTime <= endDate && e.endTime >= startDate),

    getAllEvents: () => Array.from(get().events.values()),

    moveEvent: (eventId, newStartTime, newEndTime) => {
      const event = get().events.get(eventId)
      if (!event) return
      const ns = new Date(newStartTime)
      const ne = new Date(newEndTime)
      // 防止非法时间
      if (isNaN(ns.getTime()) || isNaN(ne.getTime()) || ne <= ns) return
      if (+ns === +event.startTime && +ne === +event.endTime) return
      debugLog({ type: 'move', action: '移动事件', affected: [{ type: 'event', id: eventId, name: event.name }], undoStackLen: get().undoStack.length, redoStackLen: get().redoStack.length })
      get().pushHistory('移动事件', [{ type: 'event', id: eventId, name: event.name }])
      const updated = { ...event, startTime: ns, endTime: ne, updatedAt: new Date() }
      set((s) => ({ events: new Map(s.events).set(eventId, updated) }))
      get().save()
    },

    addEventChain: (chainData) => {
      const id = generateId('chain')
      get().pushHistory('添加事件链', [{ type: 'chain', id, name: chainData.name }])
      const chain: EventChain = {
        ...chainData,
        id,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
      set((s) => ({ eventChains: new Map(s.eventChains).set(chain.id, chain) }))
      get().save()
      return chain
    },

    updateEventChain: (id, updates) => {
      get().pushHistory('修改事件链', [{ type: 'chain', id, name: get().eventChains.get(id)?.name || id }])
      const chain = get().eventChains.get(id)
      if (!chain) return
      const updated = { ...chain, ...updates, updatedAt: new Date() }
      set((s) => ({ eventChains: new Map(s.eventChains).set(id, updated) }))
      get().save()
    },

    deleteEventChain: (id) => {
      get().pushHistory('删除事件链', [{ type: 'chain', id, name: get().eventChains.get(id)?.name || id }])
      const chainEvents = get().getEventsByChain(id)
      removeGroupReferences(new Set(chainEvents.map(e => e.id)), new Set([id]))
      set((s) => {
        const nc = new Map(s.eventChains)
        nc.delete(id)
        const ne = new Map(s.events)
        chainEvents.forEach(e => ne.delete(e.id))
        return { eventChains: nc, events: ne }
      })
      get().save()
    },

    deleteEventChains: (ids) => {
      if (ids.length === 0) return
      const chains = ids.map(id => get().eventChains.get(id)).filter(Boolean) as EventChain[]
      get().pushHistory('批量删除事件链', chains.map(c => ({ type: 'chain' as const, id: c.id, name: c.name })))
      const chainIds = new Set(ids)
      removeGroupReferences(new Set([...get().events.values()].filter(event => chainIds.has(event.chainId)).map(event => event.id)), chainIds)
      set((s) => {
        const nc = new Map(s.eventChains)
        const ne = new Map(s.events)
        ids.forEach(id => {
          nc.delete(id)
          // 级联删除该链下的事件
          Array.from(s.events.values()).filter(e => e.chainId === id).forEach(e => ne.delete(e.id))
        })
        return { eventChains: nc, events: ne }
      })
      get().save()
    },

    mergeEventChains: (targetId, sourceIds) => {
      const target = get().eventChains.get(targetId)
      if (!target) return
      const sources = sourceIds
        .filter(sid => sid !== targetId)
        .map(sid => get().eventChains.get(sid))
        .filter(Boolean) as EventChain[]
      if (sources.length === 0) return

      const affected: Array<{ type: 'chain'; id: string; name: string }> = [
        { type: 'chain', id: targetId, name: target.name },
        ...sources.map(c => ({ type: 'chain' as const, id: c.id, name: c.name })),
      ]
      get().pushHistory('合并事件链', affected)

      const mergedBatchRules = [...(target.batchRules || [])]
      for (const source of sources) {
        for (const rule of (source.batchRules || [])) {
          if (!mergedBatchRules.some(r => r.name === rule.name)) mergedBatchRules.push(rule)
        }
      }

      const sourceIdSet = new Set(sources.map(source => source.id))
      const now = new Date()
      const nextEvents = new Map(get().events)
      const nextChains = new Map(get().eventChains)
      const targetSignatures = new Set(
        Array.from(nextEvents.values())
          .filter(event => event.chainId === targetId)
          .map(event => `${event.name}\u0000${new Date(event.startTime).getTime()}`),
      )
      const replacedEventIds = new Map<string, string>()

      for (const event of Array.from(nextEvents.values())) {
        if (!sourceIdSet.has(event.chainId)) continue
        const signature = `${event.name}\u0000${new Date(event.startTime).getTime()}`

        if (targetSignatures.has(signature)) {
          const newId = generateId('event')
          nextEvents.delete(event.id)
          nextEvents.set(newId, {
            ...event,
            id: newId,
            name: `${event.name} (合并)`,
            chainId: targetId,
            createdAt: now,
            updatedAt: now,
          })
          replacedEventIds.set(event.id, newId)
        } else {
          nextEvents.set(event.id, { ...event, chainId: targetId, updatedAt: now })
          targetSignatures.add(signature)
        }
      }

      for (const source of sources) nextChains.delete(source.id)
      nextChains.set(targetId, { ...target, batchRules: mergedBatchRules, updatedAt: now })
      set({ events: nextEvents, eventChains: nextChains })

      const groupStore = useEventGroupStore.getState()
      const nextGroups = new Map(groupStore.groups)
      for (const [groupId, group] of nextGroups) {
        const containsSource = group.eventChainIds.some(id => sourceIdSet.has(id))
        const eventIds = group.eventIds.map(id => replacedEventIds.get(id) || id)
        const eventChainIds = group.eventChainIds.filter(id => !sourceIdSet.has(id))
        if (containsSource && !eventChainIds.includes(targetId)) eventChainIds.push(targetId)
        if (containsSource || eventIds.some((id, index) => id !== group.eventIds[index])) {
          nextGroups.set(groupId, { ...group, eventChainIds, eventIds, updatedAt: now })
        }
      }
      useEventGroupStore.setState({ groups: nextGroups })
      groupStore.save()
      get().save()
    },

    getEventChain: (id) => get().eventChains.get(id),

    getAllEventChains: () => Array.from(get().eventChains.values()),
    executeBatchRule: (chainId, ruleId) => {
      const chain = get().eventChains.get(chainId)
      if (!chain) return
      const rule = (chain.batchRules || []).find((r) => r.id === ruleId)
      if (!rule) return

      if (rule.mode === 'create') {
        // 重建所有创建规则：先清空该链全部事件，再重新生成
        get().applyAllBatchRules(chainId)
        return
      }

      get().pushHistory('执行批量规则', [{ type: 'chain', id: chainId, name: chain.name }])
      const allEvents = Array.from(get().events.values())
      const semesterStart = get().semesterStartDate

      const results = executeModifyRule(rule, chainId, allEvents, semesterStart)
      set((s) => {
        const ne = new Map(s.events)
        for (const { event, updates } of results) {
          const existing = ne.get(event.id)
          if (existing) {
            ne.set(event.id, { ...existing, ...updates, updatedAt: new Date() })
          }
        }
        return { events: ne }
      })
      get().save()
    },

    applyAllBatchRules: (chainId) => {
      const chain = get().eventChains.get(chainId)
      if (!chain || (chain.batchRules || []).length === 0) return
      get().pushHistory('应用批量规则', [{ type: 'chain', id: chainId, name: chain.name }])
      const semesterStart = get().semesterStartDate
      const now = new Date()

      set((s) => {
        const ne = new Map(s.events)

        // 删除该链所有旧事件
        for (const [id, evt] of ne) {
          if (evt.chainId === chainId) {
            ne.delete(id)
          }
        }

        for (const rule of (chain.batchRules || [])) {
          if (rule.mode === 'create') {
            const results = executeCreateRule(rule, chainId, semesterStart)
            results.forEach((r) => {
              const event: Event = {
                id: generateId('event'),
                name: rule.name || chain.name,
                description: '',
                startTime: r.startTime,
                endTime: r.endTime,
                chainId,
                typeId: chain.typeId,
                reminders: [],
                properties: {},
                isHighlight: false,
                priority: 0,
                color: undefined,
                createdAt: now,
                updatedAt: now,
              }
              ne.set(event.id, event)
            })
          } else {
            const results = executeModifyRule(rule, chainId, Array.from(ne.values()).filter((e) => e.chainId === chainId), semesterStart)
            for (const { event, updates } of results) {
              const existing = ne.get(event.id)
              if (existing) {
                ne.set(event.id, { ...existing, ...updates, updatedAt: new Date() })
              }
            }
          }
        }

        return { events: ne }
      })
      get().save()
    },

    setSemesterStartDate: (date) => {
      set({ semesterStartDate: date })
      get().save()
    },

    togglePinEvent: (eventId) => {
      const event = get().events.get(eventId)
      if (!event) return
      get().updateEvent(eventId, { pinned: !event.pinned })
    },

    reorderTodo: (eventIds, move) => {
      const aff = eventIds.map(id => {
        const evt = get().events.get(id)
        return { type: 'event' as const, id, name: evt?.name || id }
      })
      get().pushHistory('排序待办', aff)
      set((s) => {
        const ne = new Map(s.events)
        eventIds.forEach((id, index) => {
          const existing = ne.get(id)
          if (existing) {
            ne.set(id, { ...existing, ...(move?.id === id ? move : {}), todoOrder: index, updatedAt: new Date() })
          }
        })
        return { events: ne }
      })
      get().save()
    },

    toggleChainIncludeInTodo: (chainId) => {
      const chain = get().eventChains.get(chainId)
      if (!chain) return
      get().updateEventChain(chainId, { includeInTodo: chain.includeInTodo === false ? true : false })
    },

    addEventType: (typeData) => {
      const id = generateId('type')
      get().pushHistory('添加事件类型', [{ type: 'type', id, name: typeData.name }])
      const type: EventType = { ...typeData, id }
      set((s) => ({ eventTypes: new Map(s.eventTypes).set(type.id, type) }))
      get().save()
      return type
    },

    updateEventType: (id, updates) => {
      get().pushHistory('修改事件类型', [{ type: 'type', id, name: get().eventTypes.get(id)?.name || id }])
      const type = get().eventTypes.get(id)
      if (!type) return
      set((s) => ({ eventTypes: new Map(s.eventTypes).set(id, { ...type, ...updates }) }))
      get().save()
    },

    deleteEventType: (id) => {
      get().deleteEventTypes([id])
    },

    deleteEventTypes: (ids) => {
      if (ids.length === 0) return
      const types = ids.map(id => get().eventTypes.get(id)).filter(Boolean) as EventType[]
      if (!types.length) return
      get().pushHistory('批量删除事件类型', types.map(t => ({ type: 'type' as const, id: t.id, name: t.name })))
      set((s) => {
        const nt = new Map(s.eventTypes)
        ids.forEach(id => nt.delete(id))
        const removed = new Set(ids)
        const needsFallback = [...s.events.values(), ...s.eventChains.values()].some(item => removed.has(item.typeId))
        const fallback = needsFallback || nt.size === 0 ? [...nt.values()].find(type => type.name === '未分类' && type.category === 'custom') || { id: generateId('type'), name: '未分类', emoji: '📌', category: 'custom' as const, color: '#64748b' } : undefined
        if (fallback) nt.set(fallback.id, fallback)
        for (const [id, type] of nt) if (type.parentId && removed.has(type.parentId)) nt.set(id, { ...type, parentId: undefined })
        return { eventTypes: nt,
          events: new Map([...s.events].map(([id, event]) => [id, fallback && removed.has(event.typeId) ? { ...event, typeId: fallback.id, updatedAt: new Date() } : event])),
          eventChains: new Map([...s.eventChains].map(([id, chain]) => [id, fallback && removed.has(chain.typeId) ? { ...chain, typeId: fallback.id, updatedAt: new Date() } : chain])),
        }
      })
      get().save()
    },

    getEventType: (id) => get().eventTypes.get(id),

    getAllEventTypes: () => Array.from(get().eventTypes.values()),

    detectConflicts: (eventsToCheck) => {
      const evts = eventsToCheck || Array.from(get().events.values())
      return getConflictingEvents(evts)
    },

    save: () => {
      const s = get()
      const data = {
        events: Array.from(s.events.entries()),
        eventChains: Array.from(s.eventChains.entries()),
        eventTypes: Array.from(s.eventTypes.entries()),
        semesterStartDate: s.semesterStartDate.toISOString(),
      }
      persistence.write('eventStore', data)
    },

    load: () => {
      const raw = persistence.read('eventStore')
      if (!raw) { get().loadDefaultData(); return }
      try {
        const p = JSON.parse(raw)
        validateStoredEntries(p.events)
        validateStoredEntries(p.eventChains)
        validateStoredEntries(p.eventTypes)
        for (const [, event] of p.events) {
          if (!Number.isFinite(Date.parse(event.startTime)) || !Number.isFinite(Date.parse(event.endTime)) || Date.parse(event.endTime) <= Date.parse(event.startTime)) throw new Error('事件日期无效')
          if (event.properties != null && (typeof event.properties !== 'object' || Array.isArray(event.properties))) throw new Error('事件属性无效')
          if (event.reminders != null && !Array.isArray(event.reminders)) throw new Error('事件提醒无效')
        }
        for (const [, item] of [...p.events, ...p.eventChains]) {
          if (![item.createdAt, item.updatedAt].every(date => date == null || Number.isFinite(Date.parse(date)))) throw new Error('存档时间戳无效')
        }
        if (p.semesterStartDate && !Number.isFinite(Date.parse(p.semesterStartDate))) throw new Error('学期日期无效')
        const deserEvent = ([k, v]: [string, any]): [string, Event] => [k, { ...v, properties: v.properties || {}, reminders: v.reminders || [], startTime: new Date(v.startTime), endTime: new Date(v.endTime), createdAt: new Date(v.createdAt || v.startTime), updatedAt: new Date(v.updatedAt || v.createdAt || v.startTime) }]
        const deserChain = ([k, v]: [string, any]): [string, EventChain] => {
          const batchRules: BatchRule[] = (v.batchRules || []).map((r: any) => ({
            ...r,
            weekRange: {
              ...r.weekRange,
              startDate: r.weekRange?.startDate ? new Date(r.weekRange.startDate) : undefined,
              endDate: r.weekRange?.endDate ? new Date(r.weekRange.endDate) : undefined,
              weekStartDate: r.weekRange?.weekStartDate ? new Date(r.weekRange.weekStartDate) : undefined,
            },
          }))
          return [k, { ...v, batchRules, createdAt: new Date(v.createdAt || p.semesterStartDate || Date.now()), updatedAt: new Date(v.updatedAt || v.createdAt || p.semesterStartDate || Date.now()) }]
        }
        const types = p.eventTypes || []
        const defaultPropertyFields: Record<string, PropertyField[]> = {
          'type-course': [{ name: '地点', icon: 'MapPin' }, { name: '授课老师', icon: 'User' }, { name: '课序号', icon: 'BookOpen' }],
          'type-exam': [{ name: '地点', icon: 'MapPin' }, { name: '考试形式', icon: 'BookOpen' }, { name: '监考老师', icon: 'User' }],
          'type-lab': [{ name: '地点', icon: 'MapPin' }, { name: '实验指导老师', icon: 'User' }, { name: '实验内容', icon: 'BookOpen' }],
        }
        const patchedTypes = types.map(([id, t]: [string, any]) => {
          if (defaultPropertyFields[id] && !t.propertyFields) {
            return [id, { ...t, propertyFields: defaultPropertyFields[id] }]
          }
          // 迁移旧的 string[] propertyFields 到 PropertyField[]
          if (t.propertyFields && t.propertyFields.length > 0 && typeof t.propertyFields[0] === 'string') {
            const migrated = t.propertyFields.map((name: string) => ({ name }))
            return [id, { ...t, propertyFields: migrated }]
          }
          return [id, t]
        })
        const originalTypes = patchedTypes.map(([, t]: [string, EventType]) => t)
        const taskTypes = ensureDefaultTaskTypes(originalTypes)
        const taskEvents = migrateLegacyReports<Event>((p.events || []).map(deserEvent).map(([, e]: [string, Event]) => e), originalTypes, taskTypes)
        const typeIds = new Set(taskTypes.map(type => type.id)), chainIds = new Set(p.eventChains.map(([id]: [string, unknown]) => id))
        if (taskEvents.some(event => !typeIds.has(event.typeId) || (event.chainId && !chainIds.has(event.chainId))) || p.eventChains.some(([, chain]: [string, EventChain]) => !typeIds.has(chain.typeId))) throw new Error('存档引用无效')
        set({
          events: new Map(taskEvents.map(e => [e.id, e])),
          eventChains: new Map(migrateReportNumberAnchors<Event, EventChain>(taskEvents, taskTypes, (p.eventChains || []).map(deserChain).map(([, c]: [string, EventChain]) => c)).map(c => [c.id, c])),
          eventTypes: new Map(taskTypes.map(t => [t.id, t])),
          semesterStartDate: p.semesterStartDate ? new Date(p.semesterStartDate) : new Date(2026, 7, 31),
        })
        get().save()
      } catch {
        persistence.protect('eventStore')
        get().loadDefaultData()
      }
    },

    loadDefaultData: () => {
      const defaultTypes = [
        { id: 'type-course', name: '课程', emoji: '📚', category: 'course' as const, color: '#3B82F6', propertyFields: [{ name: '地点', icon: 'MapPin' }, { name: '授课老师', icon: 'User' }, { name: '课序号', icon: 'BookOpen' }] },
        { id: 'type-exam', name: '考试', emoji: '📝', category: 'exam' as const, color: '#EF4444', propertyFields: [{ name: '地点', icon: 'MapPin' }, { name: '考试形式', icon: 'BookOpen' }, { name: '监考老师', icon: 'User' }] },
        { id: 'type-lab', name: '实验', emoji: '🔬', category: 'lab' as const, color: '#10B981', propertyFields: [{ name: '地点', icon: 'MapPin' }, { name: '实验指导老师', icon: 'User' }, { name: '实验内容', icon: 'BookOpen' }] },
      ]
      set({ eventTypes: new Map(ensureDefaultTaskTypes(defaultTypes).map(t => [t.id, t])) })
      get().save()
    },

    clear: () => {
      set({
        events: new Map(),
        eventChains: new Map(),
        eventTypes: new Map(),
        undoStack: [],
        redoStack: [],
        canUndo: false,
        canRedo: false,
      })
      localStorage.removeItem('eventStore')
    },
  }))
)

export default useEventStore
