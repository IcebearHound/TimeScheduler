import type { Action, Snapshot } from '../integrations/contracts'
import { addDays, formatDate, getStartOfDay, getStartOfWeek, isSameDay } from './dateUtils'
import { buildCourseTaskSchedule } from './courseTaskSchedule'
import { courseTaskCompleted, courseTaskKind, courseTaskTime } from './courseTasks'
import { quickEntry, readClock } from './quickEntry'

type Entry = Snapshot['events'][number]
type Interval = { id: string; startTime: Date | string; endTime: Date | string }
export type Period = '不限' | '上午' | '下午' | '晚上'
export type Preparation = { task: Entry; until: Date; exam: boolean }
export type Plan = { date: Date; minutes: number; period: Period; title: string; moving?: Entry; preparation?: Preparation; prompt?: string }
type Reply = { type: 'reply'; text: string; ids?: string[]; actions?: Action[]; help?: boolean }
type Result = Reply | { type: 'plan'; plan: Plan } | { type: 'import' }

export const localTools = { today: '今天的日程', deadlines: '查看近期截止', exams: '查看考试安排', conflicts: '检查未来 7 天的日程冲突' }
export const quickExample = '明天 14:00–15:00 自习 @图书馆'
export const clock = (date: Date) => formatDate(date, 'HH:mm')
export const dayLabel = (date: Date, year = new Date().getFullYear()) =>
  `${date.getFullYear() === year ? '' : date.getFullYear() + '年'}${date.getMonth() + 1}月${date.getDate()}日 周${'日一二三四五六'[date.getDay()]}`
export function intervalLabel(from: Date | string, to: Date | string) {
  const a = new Date(from), b = new Date(to)
  return `${dayLabel(a)} ${clock(a)}–${isSameDay(a, b) ? '' : dayLabel(b) + ' '}${clock(b)}`
}

type Tasks = Parameters<typeof buildCourseTaskSchedule>
export function skippedTasks(events: Tasks[0], types: Tasks[1], chains: Tasks[2]) {
  const { entries } = buildCourseTaskSchedule(events, types, chains)
  const skipped = new Set<string>()
  for (const e of events) {
    // Linked lab reports follow the same rules as the corresponding lab class.
    if (entries.get(e.id)?.skipped ?? e.properties.taskSkipOverride === 'skip') skipped.add(e.id)
  }
  return skipped
}

// A study block is a separate event, never an edit to a due date or exam.
export function preparationTime(event: Parameters<typeof courseTaskKind>[0], kind: ReturnType<typeof courseTaskKind>, now: Date) {
  if (!kind || kind === '实验课' || courseTaskCompleted(event, kind, now)) return
  const until = courseTaskTime(event, kind)
  if (until > now) return until
}

export function preparationPlan(snapshot: Snapshot, task: Entry, now: Date): Plan & { preparation: Preparation } {
  const kind = courseTaskKind(task, snapshot.eventTypes)
  const until = preparationTime(task, kind, now)
  if (!until || skippedTasks(snapshot.events, snapshot.eventTypes, snapshot.eventChains).has(task.id)) {
    throw new Error('这项任务已过期、完成或跳过，请重新查询。')
  }
  const exam = kind === '考试'
  return { date: now, minutes: 60, period: '不限', preparation: { task, until, exam },
    title: ((exam ? '复习：' : '准备：') + task.name).slice(0, 500) }
}

export function preparationLabel({ until, exam }: Preparation) {
  return `${dayLabel(until)} ${clock(until)} ${exam ? '开考' : '截止'}`
}

/** One witness per conflicting event. Tracking the furthest end avoids generating
 * a quadratic number of pairs for large overlapping imports. Intervals are [a,b). */
export function conflictingEvents<T extends Interval>(events: T[]) {
  const sorted = events.map(event => ({ event, start: +new Date(event.startTime), end: +new Date(event.endTime) }))
    .sort((a, b) => a.start - b.start || b.end - a.end)
  const conflicts = new Map<string, T>()
  let latest: typeof sorted[number] | undefined
  for (const item of sorted) {
    if (latest && latest.end > item.start) {
      if (!conflicts.has(latest.event.id)) conflicts.set(latest.event.id, item.event)
      conflicts.set(item.event.id, latest.event)
    }
    if (!latest || latest.end < item.end) latest = item
  }
  return conflicts
}

export function createStudyEvent(snapshot: Snapshot, name: string, start: Date, end: Date, location?: string): Action {
  const type = snapshot.eventTypes.find(t => t.id === 'type-course')
    ?? snapshot.eventTypes.find(t => t.category === 'course' || t.category === 'custom')
  if (!type) throw new Error('请先在设置里添加课程或自定义类型，再安排普通日程。')
  return { op: 'create_event', event: {
    name, startTime: start.toISOString(), endTime: end.toISOString(), typeId: type.id, chainId: '',
    properties: location ? { location } : {}, reminders: [], isHighlight: false, priority: 0,
  } }
}

const dateToken = /今天|明天|后天|(?:本|下)?周[一二三四五六日天末]|本周|下周|未来7天|最近7天|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}月\d{1,2}[号日]?/
function rangeFor(token: string, now: Date) {
  const today = getStartOfDay(now)
  let start = today, days = 1
  if (/^\d/.test(token)) {
    const parts = token.match(/\d+/g)!.map(Number)
    const [year, month, day] = parts.length === 3 ? parts : [today.getFullYear(), ...parts]
    start = new Date(year, month - 1, day)
    if (start.getFullYear() !== year || start.getMonth() + 1 !== month || start.getDate() !== day) throw new Error('日期无效，请检查年月日。')
  } else if (token.includes('周')) {
    const weekend = token.endsWith('末')
    const offset = weekend ? 5 : '一二三四五六日'.indexOf(token.slice(-1).replace('天', '日'))
    start = addDays(getStartOfWeek(today), (token.startsWith('下') ? 7 : 0) + Math.max(0, offset))
    if (weekend) days = 2
    else if (offset === -1) days = 7
    if (!weekend && token.startsWith('周') && start < today) start = addDays(start, 7)
  } else if (token === '明天' || token === '后天') start = addDays(today, token === '明天' ? 1 : 2)
  else if (token.includes('7天')) days = 7
  return { start, until: addDays(start, days), days, label: days === 1 ? dayLabel(start, now.getFullYear()) : token.replace('7天', ' 7 天') }
}

export const periods: Period[] = ['不限', '上午', '下午', '晚上']
export function inPeriod(start: Date, period: Period) {
  const hour = start.getHours()
  return period === '不限' || (period === '上午' ? hour < 12 : period === '下午' ? hour >= 12 && hour < 18 : hour >= 18)
}

function listReply(text: string, entries: Entry[]): Reply {
  return { type: 'reply', text: text + (entries.length > 200 ? ' 仅列出前 200 项，请缩小范围。' : ''), ids: entries.slice(0, 200).map(e => e.id) }
}

/** Same eligibility for the live home brief and the drill-down list. */
export function pendingTasks<T extends Tasks[0][number]>(events: T[], types: Tasks[1], chains: Tasks[2], now: Date) {
  const skipped = skippedTasks(events, types, chains)
  return events.flatMap(event => {
    const kind = courseTaskKind(event, types)
    if (!kind || kind === '实验课') return []
    if (skipped.has(event.id) || courseTaskCompleted(event, kind, now)) return []
    return [{ event, kind, due: +courseTaskTime(event, kind) }]
  })
}

function deadlineReply(s: Snapshot, now: Date, text: string, date?: string): Reply {
  const { start, until, label } = rangeFor(date || '未来7天', now)
  const category = /作业/.test(text) ? '作业' : /报告/.test(text) ? '实验报告' : /验收/.test(text) ? '实验验收' : ''
  const lateOnly = text.includes('逾期')
  let overdue = 0
  const entries = pendingTasks(s.events, s.eventTypes, s.eventChains, now).filter(({ kind, due }) => {
    if (kind === '考试' || (category && category !== kind)) return false
    if (due >= +until || (date && due < +start) || (lateOnly && due >= +now)) return false
    if (due < +now) overdue++
    return true
  }).sort((a, b) => a.due - b.due).map(item => item.event)
  const subject = category || '任务'
  const count = entries.length
  if (lateOnly) return listReply((date ? label : '目前') + (count ? `有 ${count} 项已逾期的${subject}。` : `没有逾期的${subject}。`), entries)
  if (date) return listReply(label + (count ? `有 ${count} 项${subject}待交。` : `没有待交的${subject}。`), entries)
  return listReply(`未来 7 天有 ${count - overdue} 项${subject}待交${overdue ? '，另有 ' + overdue + ' 项已逾期' : ''}。`, entries)
}

const clockToken = /(?:上午|下午|晚上)?\d{1,2}[:：点]/
const separator = /^[-–—~～至到]/

// Query by overlap, not just start time. 09:00 includes a class starting at
// 09:00, excludes one ending then, and includes an overnight event still running.
function timeFilter(text: string, first: Date, days: number, period: Period) {
  const at = text.search(clockToken)
  const from = at < 0 ? undefined : readClock(text.slice(at))
  if (at >= 0 && !from) return
  const range = from && separator.test(from.rest)
  const to = range ? readClock(from.rest.slice(1), from.prefix) : undefined
  if (range && !to) return
  const remaining = from ? text.slice(0, at) + (to || from).rest : text
  if (clockToken.test(remaining)) return
  const windows = Array.from({ length: days }, (_, i) => {
    const day = addDays(first, i)
    const start = from ? day.setHours(from.hours, from.minutes) : day.setHours(period === '下午' ? 12 : period === '晚上' ? 18 : 0)
    let end = to ? day.setHours(to.hours, to.minutes) : from ? start + 1 : day.setHours(period === '上午' ? 12 : period === '下午' ? 18 : 24)
    if (end < start) end = +addDays(day, 1)
    return { start, end }
  })
  if (windows[0].start === windows[0].end) return
  return {
    remaining, windows,
    label: from ? ' ' + clock(new Date(windows[0].start)) + (to ? '–' + clock(new Date(windows[0].end)) : '') : period === '不限' ? '' : period,
  }
}

function agendaReply(s: Snapshot, now: Date, text: string, token: string | undefined, period: Period): Reply {
  const { start, days, label } = rangeFor(token || (clockToken.test(text) ? '今天' : '未来7天'), now)
  const filter = timeFilter(text.replace(dateToken, ''), start, days, period)
  if (!filter) return help
  // Without a date, don't hide a final just because it's more than a week away.
  const conflicts = /冲突|重叠/.test(text)
  const exam = !conflicts && text.includes('考试')
  const nextExams = exam && !token && !filter.label
  const skip = nextExams ? skippedTasks(s.events, s.eventTypes, s.eventChains) : undefined
  const scope = nextExams ? '接下来' : label + filter.label
  const candidates = s.events.filter(e => {
    if (exam && courseTaskKind(e, s.eventTypes) !== '考试' && (!e.name.includes('考试') || e.name.startsWith('复习：'))) return false
    const a = Date.parse(e.startTime), b = Date.parse(e.endTime)
    if (skip) return a > +now && !skip.has(e.id) && !courseTaskCompleted(e, '考试', now)
    return filter.windows.some(w => a < w.end && b > w.start)
  })
    .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
  if (conflicts) {
    const upcoming = !token || token === '未来7天' ? candidates.filter(e => Date.parse(e.endTime) > +now) : candidates
    const overlap = conflictingEvents(upcoming)
    return listReply(overlap.size ? `${scope}有 ${overlap.size} 项日程时间重叠。可以选择其中一项改期。` : `${scope}没有时间重叠的日程。`, upcoming.filter(e => overlap.has(e.id)))
  }
  const query = filter.remaining.replace(/上午|下午|晚上|日程|课表|安排|有什么|有哪些|有没有|几节|几门|有空|空闲|做什么|查一下|查询|查找|搜索|看看|查看|^查|^找|[吗呢？?。，,]/g, '')
    .replace(/什么时候|几点钟?|何时|在哪(?:儿|里)?|什么时间|什么地点|哪些|几时|上课时间/g, '').replace(/^[我的有]+|的$/g, '')
  const firstOnly = exam && /下次|下一场|下场/.test(query)
  const keyword = exam ? query.replace(/考试|下次|下一场|下场|近期|最近|接下来/g, '').replace(/^的|的$/g, '') : query.replace(/^上课$/, '课')
  const chains = new Map(s.eventChains.map(c => [c.id, c.name]))
  const types = new Map(s.eventTypes.map(t => [t.id, t.name]))
  const matches = candidates.filter(e => {
    if (keyword === '课' && !exam) {
      const kind = courseTaskKind(e, s.eventTypes)
      if (kind) return kind === '实验课'
      if (s.eventTypes.some(t => t.id === e.typeId && t.category === 'course')) return true
    }
    return !keyword || [e.name, e.properties.location, e.properties.地点, e.properties.teacher, e.properties.授课老师, e.properties.老师, chains.get(e.chainId), types.get(e.typeId), e.properties.taskKind]
      .some(value => value?.toLowerCase().replace(/\s/g, '').includes(keyword.toLowerCase()))
  })
  if (firstOnly && matches.length) return listReply('下一场考试是「' + matches[0].name + '」。', matches.slice(0, 1))
  const topic = exam ? '考试' : '日程'
  const what = keyword === '课' && !exam ? '课程' : keyword ? '与「' + keyword + '」相关的' + topic : topic
  const count = matches.length ? `有 ${matches.length} ${exam ? '场' : '项'}` : '没有'
  return listReply(scope + count + what + '。', matches)
}

const help: Reply = {
  type: 'reply', help: true,
  text: '本地助手能查日程、找空档，也能按「日期 时间 名称」添加安排。每行可以写一项。复杂指令可切换到 AI 模型。',
}

const unsupported = /删除|移除|取消|修改|更改|改到|改为|改期|不要|不需要|每周|每天|提醒我/
const question = /[？?]|有哪些|有什么|有没有|有空|空档|有课|几[门节点]|做什么|什么时候|什么时间|何时|在哪|查一下|[吗呢]$|冲突|重叠/
const command = /^(?:添加|新增|新建|安排|记录|加一个)\s*/

function normalizeLine(input: string) {
  return input.trim().replace(/^(?:请)?(?:帮我)?\s*/, '').replace(command, '')
    .replace(/星期/g, '周').replace(/这周/g, '本周').replace(/今晚/g, '今天晚上').replace(/明晚/g, '明天晚上')
    .replace(/今早/g, '今天上午').replace(/明早/g, '明天上午')
    .replace(/(?<!周)([一二两三四五六七八九]?[十][一二三四五六七八九]?|[一二两三四五六七八九])(?=\s*(?:点|个?半?小时|分钟))/g, n => {
      const digit = (s: string) => '零一二三四五六七八九'.indexOf(s.replace('两', '二'))
      const [high, low] = n.split('十')
      return String(low == null ? digit(high) : (high ? digit(high) : 1) * 10 + digit(low))
    })
    .replace(/(\d)\s+(?=点|[:：])/g, '$1')
}

function durationIn(text: string) {
  const match = /(\d+(?:\.\d+)?)\s*个?(半)?(分钟|小时)|半个?小时/.exec(text)
  if (!match) return
  const minutes = match[1] ? (Number(match[1]) + (match[2] ? .5 : 0)) * (match[3] === '小时' ? 60 : 1) : 30
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 840) throw new Error('时长应为 1–840 分钟。')
  return { minutes, rest: text.replace(match[0], '').trim() }
}

function localDraft(line: string, now: Date) {
  if (unsupported.test(line) || question.test(line)) return
  const token = line.match(dateToken)?.[0]
  if (token && dateToken.test(line.replace(token, ''))) return
  const explicit = token && /^\d/.test(token) && line.startsWith(token)
  const draft = quickEntry(explicit ? line.slice(token.length) : line, explicit ? rangeFor(token, now).start : now, now, 60)
  if (!draft) return
  const endSpecified = separator.test(readClock(line.slice(line.search(clockToken)))?.rest || '')
  const duration = durationIn(draft.name)
  if (duration) {
    const end = new Date(+draft.start + duration.minutes * 60000)
    if (endSpecified && +end !== +draft.end) throw new Error('时长和结束时间不一致，请保留其中一个。')
    draft.end = end
  }
  const name = (duration ? duration.rest : draft.name).replace(command, '').trim()
  if (!name) return
  const place = !draft.location && /^在(.+?)\s*(自习|讨论|上课|开会|复习|学习|读书|跑步)$/.exec(name)
  return { ...draft, name: place ? place[2] : name, location: place ? place[1].trim() : draft.location, defaulted: !duration && !endSpecified }
}

export function localRequest(snapshot: Snapshot, input: string, now: Date): Result {
  const lines = input.split(/\r?\n/).map(normalizeLine).filter(Boolean)
  if (lines.length > 200) throw new Error('一次最多添加 200 项日程，请分批输入。')
  const text = lines.join('').replace(/\s+/g, '')
  if (/^导入课[程]?表$/.test(text)) return { type: 'import' }
  if (/^(?:现在)?(?:几点了?|今天几号|今天周几|今天是周几|现在时间)[？?]?$/.test(text)) return { type: 'reply', text: `现在是 ${now.getFullYear()}年${dayLabel(now, now.getFullYear())} ${clock(now)}。` }

  const drafts = lines.map(line => localDraft(line, now))
  if (drafts.some(Boolean) || lines.length > 1) {
    const invalid = drafts.findIndex(d => !d)
    if (invalid !== -1) throw new Error(`第 ${invalid + 1} 行没有识别出时间和名称。请按「${quickExample}」填写。`)
    const actions = drafts.map(d => createStudyEvent(snapshot, d!.name, d!.start, d!.end, d!.location))
    const note = drafts.some(d => d?.defaulted) ? '未指定时长或结束时间的，按 1 小时安排。' : ''
    return { type: 'reply', text: `请核对这 ${actions.length} 项安排。` + note, actions }
  }

  if (unsupported.test(text)) return help
  const token = text.match(dateToken)?.[0]
  if (token && dateToken.test(text.replace(token, ''))) return help
  const period = periods.find(p => text.includes(p)) ?? '不限'
  if (/空档|空闲|有空|找时间/.test(text) && !clockToken.test(text)) {
    const amount = durationIn(text)
    const title = (amount?.rest || text).match(/(?:空档|空闲时间|找时间)(?:用来|来|安排)?((?:预习|复习|自习|学习|读书|准备|写作业|开会|跑步|讨论)[^？?。]*)/)?.[1]
    return { type: 'plan', plan: { date: rangeFor(token || '今天', now).start, minutes: amount?.minutes ?? 60, period, title: title || '自习' } }
  }
  if (/截止|待交|待提交|逾期|ddl/i.test(text)) return deadlineReply(snapshot, now, text, token)
  if (token || clockToken.test(text) || /日程|课表|考试|上课|冲突|重叠|^查|^搜索|^找/.test(text)) return agendaReply(snapshot, now, text, token, period)
  return help
}
