import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quickEntry } from '../src/utils/quickEntry'

const now = new Date(2026, 11, 31, 18)
const date = new Date(2027, 1, 6)
const parse = (text: string) => quickEntry(text, date, now, 90)

test('time prefixes use the selected day, explicit dates use the real clock', () => {
  assert.deepEqual(parse('14:00 自习 @图书馆 201'), {
    start: new Date(2027, 1, 6, 14), end: new Date(2027, 1, 6, 15, 30), name: '自习', location: '图书馆 201',
  })
  assert.deepEqual(parse('明天下午3点半到5点 研讨会'), {
    start: new Date(2027, 0, 1, 15, 30), end: new Date(2027, 0, 1, 17), name: '研讨会', location: undefined,
  })
  assert.deepEqual(parse('下周一 23：30–01:00 观星')?.end, new Date(2027, 0, 5, 1))
  assert.equal(parse('明天 14:00 合练 @图书馆 @小组')?.location, '图书馆 @小组')
  assert.deepEqual(parse('周三 8点 早读')?.start, new Date(2027, 0, 6, 8))
})
test('a title without a clear time or event name stays literal', () => {
  for (const text of ['周一晨会','16:99 会议','26:00 会议','明天 14:30','14:00-14:00 课程','2026 年度总结']) assert.equal(parse(text), undefined)
})
