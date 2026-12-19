import { actionsSchema, type Action, type Snapshot } from '../integrations/contracts'
import { conflictingEvents, intervalLabel, type Preparation } from './agentLocal'
import { reminderMinutes, reminderPresets } from './reminderTime'
import { formatDate } from './dateUtils'

export interface Proposal {
  snapshot: Snapshot
  revision: string
  actions: Action[]
  preparation?: Preparation
}

type Entry = Snapshot['events'][number]
type Chain = Snapshot['eventChains'][number]
type Rules = NonNullable<Chain['taskRules']>
export type Change = { label: string; before?: string; value: string }
export interface ReviewRow {
  title: string
  name: string
  detail?: string
  fields: Change[]
  conflict?: string
  entry?: Entry
}

const labels: Record<string, string> = {
  name: '名称', typeId: '类型', chainId: '所属事件链', description: '描述', reminders: '提醒',
  isHighlight: '重点', priority: '优先级', pinned: '置顶', todoOrder: '待办顺序', color: '颜色',
  location: '地点', notes: '备注', teacher: '授课老师', courseCode: '课序号', examForm: '考试形式',
  supervisor: '监考老师', labTeacher: '实验指导老师', labContent: '实验内容', completed: '已完成',
  completedAt: '完成时间', taskKind: '任务类别', taskContent: '任务内容', submissionMethod: '提交方式',
  submissionUrl: '提交链接', labGroupId: '关联实验', classCompletionOverride: '手动设置完成状态',
  taskSkipOverride: '跳过状态', homeworkAnchor: '作业编号起点', reportAnchor: '报告编号起点',
  labAnchor: '实验编号起点', examAnchor: '考试编号起点', skipHolidays: '跳过节假日',
  extraSkipDates: '额外跳过日期', keepDates: '照常进行日期', completedProgress: '完成进度',
  defaultReminders: '默认提醒', includeInTodo: '显示在待办', batchRules: '批量规则',
}
const missing = '未设置'
const yesNo = (value: boolean) => value ? '是' : '否'
function readable(key: string, value: unknown): string {
  if (value === undefined || value === '') return missing
  if (typeof value === 'boolean') return yesNo(value)
  if (['completed', 'classCompletionOverride'].includes(key) && (value === 'true' || value === 'false')) return yesNo(value === 'true')
  if (key === 'completedAt' && typeof value === 'string' && !isNaN(Date.parse(value))) return formatDate(new Date(value), 'YYYY-MM-DD HH:mm')
  if (key === 'taskSkipOverride') return value === 'skip' ? '跳过' : value === 'keep' ? '照常进行' : String(value)
  return String(value)
}

function reminders(value: Entry['reminders']) {
  return value.map(r => {
    const when = reminderPresets.find(p => p[0] === r.time)?.[1] ?? `${reminderMinutes(r.time)} 分钟前`
    return (r.label ? r.label + ' · ' : '') + when + (!r.enabled ? '（关闭）' : r.notified ? '（已通知）' : '')
  }).join('、') || '无'
}

function rulesFields(rules: Rules, events: Map<string, Entry>) {
  const fields: Record<string, string> = {}
  for (const [key, value] of Object.entries(rules)) {
    if (value === undefined) continue
    if (typeof value === 'boolean') fields[key] = yesNo(value)
    else if (Array.isArray(value)) fields[key] = value.join('、') || '无'
    else if ('eventId' in value) {
      const e = events.get(value.eventId)
      fields[key] = `${e ? e.name + ' · ' + intervalLabel(e.startTime, e.endTime) : value.eventId} → 第 ${value.number} 次`
    } else {
      const progress: Record<string, string> = { homework: '作业', report: '报告', acceptance: '验收' }
      fields[key] = Object.entries(value).map(([k, n]) => progress[k] + '：' + (n ?? '暂无')).join('、') || '自动'
    }
  }
  return fields
}

function compareFields(after: Record<string, string>, before?: Record<string, string>): Change[] {
  const fields: Change[] = []
  for (const key of new Set([...Object.keys(after), ...Object.keys(before || {})])) {
    if (before && before[key] === after[key]) continue
    fields.push({ label: labels[key] || key, before: before && (before[key] || missing), value: after[key] || missing })
  }
  return fields
}

// Assign IDs once so the reviewed, conflict-checked and committed items are identical.
export function prepareActions(actions: Action[]): Action[] {
  return actionsSchema.parse(actions).map(a => a.op === 'create_event' && !a.id ? { ...a, id: crypto.randomUUID() } : a)
}

/** Chains, task rules, linked lab items and sequential edits must remain atomic. */
export function canSelectActions({ actions, snapshot }: Proposal) {
  if (actions.length < 2 || new Set(actions.map(a => a.id)).size !== actions.length) return false
  const linked = new Set(snapshot.events.filter(e => e.properties.labGroupId).map(e => e.id))
  return actions.every(a => {
    if (a.op === 'create_event') return !!a.id && !a.event.properties.labGroupId
    if (a.op === 'update_event') return !linked.has(a.id) && !a.changes.properties?.labGroupId
    return a.op === 'delete_event' && !linked.has(a.id)
  })
}

export function reviewActions(snapshot: Snapshot, actions: Action[], omitted: ReadonlySet<number>) {
  const events = new Map(snapshot.events.map(e => [e.id, e]))
  const chains = new Map(snapshot.eventChains.map(c => [c.id, c]))
  const types = new Map(snapshot.eventTypes.map(t => [t.id, t.name]))
  const fieldsFor = (e: Entry, full: boolean) => {
    const fields: Record<string, string> = {}
    if (full) fields.name = e.name
    fields.typeId = types.get(e.typeId) || e.typeId
    if (e.chainId) fields.chainId = chains.get(e.chainId)?.name || e.chainId
    for (const [key, value] of Object.entries(e.properties)) {
      if (value !== undefined && value !== '') fields['prop:' + key] = readable(key, value)
    }
    if (e.reminders.length || full) fields.reminders = reminders(e.reminders)
    for (const key of ['description', 'isHighlight', 'pinned', 'priority', 'todoOrder', 'color'] as const) {
      if (full || e[key]) fields[key] = readable(key, e[key])
    }
    return fields
  }
  const rows = actions.map((action, index): ReviewRow => {
    if (action.op === 'create_chain') {
      const c = action.chain
      chains.set(action.id, { ...c, id: action.id, createdAt: '', updatedAt: '' })
      const values: Record<string, string> = {
        typeId: types.get(c.typeId) || c.typeId, color: c.color, defaultReminders: reminders(c.defaultReminders),
        ...rulesFields(c.taskRules || {}, events),
      }
      if (c.description) values.description = c.description
      if (c.includeInTodo != null) values.includeInTodo = yesNo(c.includeInTodo)
      if (c.batchRules?.length) values.batchRules = c.batchRules.map(r => r.name).join('、')
      return { title: '新建事件链', name: c.name, fields: compareFields(values) }
    }
    if (action.op === 'set_course_task_rules') {
      const chain = chains.get(action.id)!
      const fields = compareFields(rulesFields(action.rules, events), rulesFields(chain.taskRules || {}, events))
      chains.set(action.id, { ...chain, taskRules: action.rules })
      return { title: '修改规则', name: chain.name, fields }
    }
    const before = action.op === 'create_event' ? undefined : events.get(action.id)!
    const entry = action.op === 'create_event'
      ? { ...action.event, id: action.id!, createdAt: '', updatedAt: '' }
      : action.op === 'delete_event' ? before! : { ...before!, ...action.changes }
    if (!omitted.has(index)) {
      if (action.op === 'delete_event') events.delete(action.id)
      else events.set(entry.id, entry)
    }
    const update = action.op === 'update_event'
    const fields = compareFields(fieldsFor(entry, update), update && before ? fieldsFor(before, true) : undefined)
    const time = intervalLabel(entry.startTime, entry.endTime)
    const changedTime = before && (+new Date(before.startTime) !== +new Date(entry.startTime) || +new Date(before.endTime) !== +new Date(entry.endTime))
    if (changedTime) fields.unshift({ label: '时间', before: intervalLabel(before.startTime, before.endTime), value: time })
    return {
      title: update ? '修改' : action.op === 'delete_event' ? '删除' : '新增',
      name: before?.name ?? entry.name, detail: changedTime ? undefined : time, entry,
      fields: fields.map(f => {
        if (!f.label.startsWith('prop:')) return f
        const key = f.label.slice(5)
        return { ...f, label: Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : key }
      }),
    }
  })
  // Evaluate against the final schedule, not a soon-to-be-deleted or moved event.
  const conflicts = conflictingEvents([...events.values()])
  rows.forEach((row, i) => {
    if (!row.entry || omitted.has(i)) return
    const action = actions[i]
    if (action.op !== 'create_event' && !(action.op === 'update_event' && (action.changes.startTime || action.changes.endTime))) return
    const other = conflicts.get(row.entry.id)
    if (other) row.conflict = `与「${other.name}」时间重叠 · ${intervalLabel(other.startTime, other.endTime)}`
  })
  return rows
}
