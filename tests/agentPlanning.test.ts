import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conflictingEvents, localRequest, localTools, preparationLabel, preparationPlan } from '../src/utils/agentLocal'
import { canSelectActions, prepareActions, reviewActions } from '../src/utils/agentReview'
import { agentInstruction, emptyCalendar } from '../src/integrations/agentContext'
import { projectActions, type Snapshot } from '../src/integrations/contracts'
import type { AgentMessage } from '../src/stores/agentHistoryStore'

const now = new Date(2026, 11, 19, 10, 5)
const iso = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).toISOString()
const entry = (name: string, startTime: string, endTime: string, properties: Record<string, string> = {}) => ({
  id: name, name, startTime, endTime, properties, chainId: 'math', typeId: 'course', reminders: [],
  isHighlight: false, priority: 0, createdAt: iso(1, 0), updatedAt: iso(1, 0),
})
const archive = (events: Snapshot['events'] = []): Snapshot => ({
  ...emptyCalendar(now), events,
  eventTypes: [{ id: 'course', name: '课程', emoji: '', category: 'course', color: '#3355ef' }],
  eventChains: [{ id: 'math', name: '高数', typeId: 'course', color: '#3355ef', defaultReminders: [], createdAt: iso(1, 0), updatedAt: iso(1, 0) }],
})
function ask(s: Snapshot, prompt: string) {
  const result = localRequest(s, prompt, now)
  assert.equal(result.type, 'reply')
  return result
}

test('local dates use the calendar, crossing midnight but excluding exact midnight endings', () => {
  const s = archive([
    entry('昨天', iso(18, 22), iso(19, 0)), entry('夜间', iso(18, 23), iso(19, 1)),
    entry('自习', iso(19, 15), iso(19, 16), { location: '图书馆' }),
    entry('讨论', iso(23, 14), iso(23, 15)), entry('周会', iso(30, 13), iso(30, 15)),
  ])
  assert.deepEqual(ask(s, localTools.today).ids, ['夜间', '自习'])
  assert.deepEqual(ask(s, '今天下午 图书馆').ids, ['自习'])
  assert.deepEqual(ask(s, '周末的日程').ids, ['夜间', '自习'])
  assert.deepEqual(ask(s, '下周三 高数').ids, ['讨论'])
  assert.deepEqual(ask(s, '下周三上午有什么课？').ids, [])
  assert.deepEqual(ask(s, '2026-12-30 课表').ids, ['周会'])
  assert.throws(() => ask(s, '2月30日'), /日期无效/)
  assert.equal(ask(s, '明天改期').actions, undefined)
  assert.match(ask(s, '今天几号').text, /2026年12月19日/)
  assert.equal(localRequest(s, '导入课程表', now).type, 'import')
})

test('a multi-line draft either previews every line or points out the invalid one', () => {
  const s = archive()
  const actions = prepareActions(ask(s, '明天 14:00–15:00 自习 @图书馆\n12月31日 23:30–00:30 跨年\n下周三 下午3点半 讨论').actions!)
  assert.equal(new Set(actions.map(a => a.id)).size, 3)
  const result = projectActions(s, actions, () => 'default')
  assert.equal(result.events[0].startTime, iso(20, 14))
  assert.equal(result.events[0].properties.location, '图书馆')
  assert.equal(result.events[1].endTime, iso(32, 0, 30))
  assert.equal(result.events[2].startTime, iso(23, 15, 30))
  assert.equal(result.events[2].endTime, iso(23, 16, 30))
  assert.throws(() => ask(s, '明天 9点 自习\n25:00 错误'), /第 2 行/)
  assert.throws(() => ask(s, '9点 任务\n'.repeat(201)), /最多添加 200/)
  assert.equal(s.events.length, 0)
})

test('time questions stay read-only, including overnight events, boundary minutes and Chinese numerals', () => {
  const s = archive([
    entry('跨天', iso(19, 22), iso(20, 9)),
    entry('高数研讨', iso(20, 9), iso(20, 10, 30)),
    entry('复习', iso(20, 13), iso(20, 15, 30)),
  ])
  assert.deepEqual(ask(s, '明天上午 9 点有什么课？').ids, ['高数研讨'])
  assert.deepEqual(ask(s, '明天上午有课吗').ids, ['跨天', '高数研讨'])
  assert.deepEqual(ask(s, '明天下午三点有空吗？').ids, ['复习'])
  assert.deepEqual(ask(s, '明天 10:30 到 13:00 有哪些安排').ids, [])
  assert.deepEqual(ask(s, '明天 9 点半').ids, ['高数研讨'])
  for (const text of ['明天九点取消高数', '明天 9 点不要开会', '明天 9点有课吗', '明天 9点到后天 10点 做什么？', '明天 9 点查一下', '明天25点 开会']) {
    assert.equal(ask(s, text).actions, undefined, text)
  }
  assert.throws(() => ask(s, '明天 12:00 讨论\n明天下午三点有课吗？'), /第 2 行/)
})

test('every draft supports Chinese time, command prefixes, places and explicit dates', () => {
  const s = archive()
  const result = ask(s, '请帮我明天下午三点到四点在图书馆自习\n后天上午十点半安排讨论 @教学楼 101\n添加 2027-01-01 09:00 开会')
  const { events } = projectActions(s, prepareActions(result.actions!), () => 'default')
  assert.equal(events[0].name, '自习')
  assert.equal(events[0].properties.location, '图书馆')
  assert.equal(events[0].startTime, iso(20, 15))
  assert.equal(events[0].endTime, iso(20, 16))
  assert.equal(events[1].startTime, iso(21, 10, 30))
  assert.equal(events[1].name, '讨论')
  assert.equal(events[1].properties.location, '教学楼 101')
  assert.equal(events[2].startTime, iso(32, 9))
  const byLength = projectActions(s, prepareActions(ask(s, '明晚七点 复习高数一个半小时 @宿舍').actions!), () => 'default')
  assert.equal(byLength.events[0].name, '复习高数')
  assert.equal(byLength.events[0].endTime, iso(20, 20, 30))
  assert.throws(() => ask(s, '明天 12:00–13:30 复习30分钟'), /不一致/)
})

test('a planner request retains date, duration and period', () => {
  const result = localRequest(archive(), '帮我找明天下午 90 分钟空档', now)
  assert.equal(result.type, 'plan')
  assert.equal(result.plan.minutes, 90)
  assert.equal(result.plan.period, '下午')
  assert.equal(result.plan.date.toISOString(), iso(20, 0))
  const other = localRequest(archive(), '找下周一晚上两个小时空档复习概率论', now)
  assert.equal(other.type, 'plan')
  assert.equal(other.plan.minutes, 120)
  assert.equal(other.plan.title, '复习概率论')
  assert.equal(other.plan.date.toISOString(), iso(21, 0))
  assert.throws(() => localRequest(archive(), '找 0 分钟空档', now), /时长/)
})

test('deadlines use due times, include overdue legacy items and exclude completed or skipped work', () => {
  const due = { taskKind: '作业' }
  const s = archive([
    entry('逾期', iso(18, 12), iso(18, 13), due), entry('已交', iso(20, 5), iso(20, 6), { ...due, completed: 'true' }),
    entry('跳过', iso(20, 16), iso(20, 17), { ...due, taskSkipOverride: 'skip' }),
    entry('报告', iso(19, 23), iso(20, 0), { taskKind: '实验报告' }),
    entry('旧版验收', iso(21, 16), iso(21, 17), { taskKind: '实验' }),
    entry('过远', iso(25, 23), iso(26, 0), due), entry('考试', iso(21, 15), iso(21, 17), { taskKind: '考试' }),
  ])
  const result = ask(s, localTools.deadlines)
  assert.deepEqual(result.ids, ['逾期', '报告', '旧版验收'])
  assert.match(result.text, /1 项已逾期/)
  assert.deepEqual(ask(s, '明天截止').ids, ['报告'])
  assert.deepEqual(ask(s, '明天截止的作业').ids, [])
  assert.deepEqual(ask(s, '待交的报告').ids, ['报告'])
  assert.deepEqual(ask(s, '有哪些逾期任务？').ids, ['逾期'])
})

test('exam and class questions find typed tasks without creating an event or counting homework as a class', () => {
  const s = archive([
    entry('高数课', iso(20, 8), iso(20, 10)), entry('待交', iso(20, 14), iso(20, 15), { taskKind: '作业' }),
    entry('期末测验', iso(20, 15), iso(20, 17), { taskKind: '考试' }),
    { ...entry('笔试', iso(23, 9), iso(23, 11)), chainId: '', typeId: 'exam' },
  ])
  s.eventTypes.push({ id: 'exam', name: '期末', category: 'exam', emoji: '', color: '#009900' })
  assert.deepEqual(ask(s, '明天几点上课？').ids, ['高数课'])
  assert.deepEqual(ask(s, '什么时候考试？').ids, ['期末测验', '笔试'])
  assert.deepEqual(ask(s, '我的高数什么时候考试').ids, ['期末测验'])
  assert.deepEqual(ask(s, '周三考试在哪？').ids, ['笔试'])
  assert.equal(ask(s, '明天下午三点考试在哪').actions, undefined)
  s.events.push(entry('期中', iso(18, 10), iso(18, 12), { taskKind: '考试' }),
    entry('取消', iso(24, 10), iso(24, 12), { taskKind: '考试', taskSkipOverride: 'skip' }),
    entry('跨年考试', iso(34, 10), iso(34, 12), { taskKind: '考试' }),
    entry('复习：跨年考试', iso(24, 14), iso(24, 15)))
  assert.deepEqual(ask(s, localTools.exams).ids, ['期末测验', '笔试', '跨年考试'])
  assert.deepEqual(ask(s, '下一场考试什么时候？').ids, ['期末测验'])
})

test('preparation plans end by submission time or exam start and leave the task untouched', () => {
  const report = entry('实验报告', iso(21, 23), iso(22, 0), { taskKind: '实验报告' })
  const exam = entry('高数期末', iso(23, 10), iso(23, 12), { taskKind: '考试' })
  const s = archive([report, exam])
  const original = structuredClone(s)
  const prep = preparationPlan(s, report, now)
  assert.equal(prep.title, '准备：实验报告')
  assert.equal(prep.minutes, 60)
  assert.equal(prep.preparation.until.toISOString(), report.endTime)
  assert.match(preparationLabel(prep.preparation), /12月22日 周二 00:00 截止/)
  const review = preparationPlan(s, exam, now)
  assert.equal(review.title, '复习：高数期末')
  assert.equal(review.preparation.until.toISOString(), exam.startTime)
  assert.match(preparationLabel(review.preparation), /12月23日 周三 10:00 开考/)
  assert.throws(() => preparationPlan(s, exam, new Date(exam.startTime)), /已过期/)
  assert.deepEqual(s, original)
})

test('preparation excludes completed, expired, skipped and non-deadline items, including linked lab reports', () => {
  const items = [
    entry('已过期', iso(19, 8), iso(19, 10), { taskKind: '作业' }),
    entry('标记完成', iso(20, 14), iso(20, 15), { taskKind: '作业', completed: 'true' }),
    entry('跳过的课程', iso(20, 9), iso(20, 10), { taskKind: '实验课', labGroupId: 'one', taskSkipOverride: 'skip' }),
    entry('关联报告', iso(21, 9), iso(21, 10), { taskKind: '实验报告', labGroupId: 'one' }),
    { ...entry('未关联作业', iso(21, 11), iso(21, 12), { taskKind: '作业', taskSkipOverride: 'skip' }), chainId: '' },
    entry('正常实验课', iso(21, 13), iso(21, 14), { taskKind: '实验课' }),
    entry('随堂讨论', iso(20, 10), iso(20, 11)),
  ]
  const s = archive(items)
  for (const item of items) assert.throws(() => preparationPlan(s, item, now), /已过期、完成或跳过/, item.name)
  assert.deepEqual(ask(s, localTools.deadlines).ids, ['已过期'])
})

test('the conflict sweep agrees with pairwise half-open overlaps for ties, nested events and endpoints', () => {
  for (let seed = 0; seed < 30; seed++) {
    const batch = Array.from({ length: 40 }, (_, i) => {
      const start = ((i + 3) * (seed + 7) * 11) % 1400
      return entry(String(i), iso(19, 0, start), iso(19, 0, start + (i * 7 + seed) % 120 + 1))
    })
    const conflicts = conflictingEvents(batch)
    for (const e of batch) {
      const witness = conflicts.get(e.id)
      const overlap = (o: typeof e) => o.id !== e.id && e.startTime < o.endTime && e.endTime > o.startTime
      assert.equal(!!witness, batch.some(overlap))
      if (witness) assert.ok(overlap(witness))
    }
  }
})

test('the review shows field removals, checks the selected final schedule and keeps dependencies together', () => {
  const snapshot = archive([entry('讲座', iso(20, 14), iso(20, 16), { location: 'A101', notes: '作业' })])
  const actions = prepareActions([
    { op: 'update_event', id: '讲座', changes: { startTime: iso(20, 16), endTime: iso(20, 17), properties: { location: 'B102' } } },
    ...ask(snapshot, '明天 14:00–15:00 自习').actions!,
  ])
  const proposal = { snapshot, actions, revision: 'test' }
  const rows = reviewActions(snapshot, actions, new Set())
  assert.equal(rows[1].conflict, undefined)
  assert.match(reviewActions(snapshot, actions, new Set([0]))[1].conflict!, /讲座/)
  assert.match(rows[0].fields.find(f => f.label === '时间')!.before!, /14:00/)
  assert.deepEqual(rows[0].fields.find(f => f.label === '地点'), { label: '地点', before: 'A101', value: 'B102' })
  assert.deepEqual(rows[0].fields.find(f => f.label === '备注'), { label: '备注', before: '作业', value: '未设置' })
  assert.equal(canSelectActions(proposal), true)
  assert.equal(canSelectActions({ ...proposal, actions: [actions[0], actions[0]] }), false)
  actions.push({ op: 'set_course_task_rules', rules: { homeworkAnchor: { eventId: '讲座', number: 2 } }, id: 'math' })
  assert.equal(canSelectActions(proposal), false)
  assert.match(reviewActions(snapshot, actions, new Set())[2].fields[0].value, /讲座.*第 2 次/)
  assert.equal(snapshot.events[0].properties.location, 'A101')
})

test('chat-only mode excludes local and prior calendar turns, file contents and failed attempts', () => {
  const messages: AgentMessage[] = [
    { role: 'user', text: '旧版对话' }, { role: 'user', text: '课程内容', source: 'model' },
    { role: 'assistant', text: '本地操作', source: 'local' },
    { role: 'user', text: '中断请求', source: 'chat', status: 'cancelled' },
    { role: 'assistant', text: '仅对话回复', source: 'chat', ids: ['无关编号'], generatedFiles: [{ name: '说明.txt', content: '文件正文' }] },
  ]
  const privateTurn = agentInstruction(messages, '继续', true, now)
  assert.doesNotMatch(privateTurn, /无关编号|文件正文|课程内容|旧版对话|本地操作|中断请求/)
  assert.match(privateTurn, /说明.txt/)
  const included = JSON.parse(agentInstruction(messages, '继续', false, now))
  assert.deepEqual(included.conversation.map((m: AgentMessage) => m.text), ['旧版对话', '课程内容'])
})

test('the context limit preserves the latest instruction in full', () => {
  const history: AgentMessage[] = Array.from({ length: 20 }, (_, i) => ({ role: 'assistant', text: String(i).padEnd(3900, '中') }))
  const instruction = 'a'.repeat(3500) + ' 保留最后一行'
  const encoded = agentInstruction(history, instruction, false, now)
  assert.ok(encoded.length <= 20000)
  assert.equal(JSON.parse(encoded).instruction, instruction)
  assert.equal(JSON.parse(encoded).conversation.at(-1).text.slice(0, 2), '19')
  assert.throws(() => agentInstruction([], 'x'.repeat(20000), false, now), /太长/)
})
