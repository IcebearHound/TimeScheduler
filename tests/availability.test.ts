import { test } from 'node:test'
import assert from 'node:assert/strict'
import { availableWeek, nextAvailable } from '../src/utils/availability'

const d = (day: number, hour = 0, minute = 0) => new Date(2026, 11, day, hour, minute)
const busy = (startTime: Date, endTime: Date, id = 'busy') => ({ id, startTime, endTime })

test('free starts respect overlapping blocks, overnight events and exact boundaries', () => {
  const events = [busy(d(12, 11), d(12, 12, 1)), busy(d(11, 22), d(12, 9)), busy(d(12, 10), d(12, 11, 45)), busy(d(12, 10), d(12, 10, 30))]
  const week = availableWeek(events, d(12), 60, d(12))
  assert.deepEqual(week[0].slots.slice(0, 2), [
    { start: d(12, 9), end: d(12, 10) },
    { start: d(12, 12, 15), end: d(12, 13, 15) },
  ])
  assert.deepEqual(week[6].slots.at(-1)?.end, d(18, 22))
  assert.equal(week.length, 7)
})

test('suggestions preserve duration, skip past times and ignore only the draft being edited', () => {
  const events = [busy(d(12, 10), d(12, 21), 'mine'), busy(d(12, 12), d(12, 14))]
  assert.deepEqual(nextAvailable(events, d(12, 12), 90, d(12, 10), 'mine'), { start: d(12, 14), end: d(12, 15, 30) })
  assert.deepEqual(nextAvailable(events, d(12, 12), 90, d(12, 10))?.start, d(13, 8))
  assert.deepEqual(nextAvailable([], d(11), 45, d(12, 10, 4))?.start, d(12, 10, 15))
  assert.equal(nextAvailable([busy(d(12), d(19))], d(12), 30, d(12)), undefined)
  assert.equal(nextAvailable([], d(12), 1440, d(12)), undefined)
})
