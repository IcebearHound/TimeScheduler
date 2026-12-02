import test from 'node:test'
import assert from 'node:assert/strict'
import type { Event, EventGroup } from '../src/types/event'
import { calendarDays, calendarRange, eventsInView, pageDate } from '../src/utils/calendarView'
import { getConflictingEvents } from '../src/utils/eventUtils'
import { timelineLayout } from '../src/utils/timelineLayout'
import { formatDate } from '../src/utils/dateUtils'

const date = (day: string, time = '00:00') => new Date(`${day}T${time}`)
const event = (id: string, startTime: Date, endTime: Date, chainId = '', typeId = 'course'): Event => ({
  id, name: id, startTime, endTime, chainId, typeId, reminders: [], properties: {},
  priority: 0, isHighlight: false, createdAt: startTime, updatedAt: startTime,
})

test('calendar pagination and ranges use local dates at month and year boundaries', () => {
  const last = date('2026-12-31', '19:20')
  assert.equal(formatDate(pageDate(last, 'day', 7, 1)), '2027-01-01')
  assert.equal(formatDate(pageDate(last, 'week', 3, 1)), '2027-01-03')
  assert.deepEqual(calendarDays(last, 3).map(d => formatDate(d, 'YYYY-MM-DD HH:mm')), ['2026-12-31 00:00', '2027-01-01 00:00', '2027-01-02 00:00'])
  assert.equal(formatDate(pageDate(date('2027-01-31'), 'month', 7, 1)), '2027-02-28')
  assert.deepEqual(calendarRange(date('2026-10-26'), 'month', 7).map(d => formatDate(d)), ['2026-09-28', '2026-11-09'])
})

test('calendar clipping retains overnight events and excludes adjacent midnight-only overlaps', () => {
  const current = date('2026-11-18')
  const previous = date('2026-11-17', '22:00')
  const next = date('2026-11-19')
  const events = [event('ends-at-start', previous, current), event('overnight', previous, date('2026-11-18', '06:00')), event('next', next, date('2026-11-19', '03:00'))]
  assert.deepEqual(eventsInView(events, new Map(), new Set(), new Set(), calendarRange(current, 'day', 7)).map(e => e.id), ['overnight'])
  assert.deepEqual(eventsInView(events, new Map(), new Set(), new Set(), calendarRange(current, 'week', 3)).map(e => e.id), ['overnight', 'next'])
})

test('calendar filters combine individual group members, chain members and hidden types', () => {
  const day = date('2026-11-18', '12:00'), end = date('2026-11-18', '13:00')
  const events = [event('linked', day, end, 'lab'), event('direct', day, end), event('exam', day, end, '', 'exam'), event('visible', day, end)]
  const group: EventGroup = { id: 'group', name: 'group', eventIds: ['direct'], eventChainIds: ['lab'], createdAt: day, updatedAt: day }
  const groups = new Map([[group.id, group]])
  const range = calendarRange(day, 'day', 1)
  const filter = (currentGroups: Map<string, EventGroup>) => eventsInView(events, currentGroups, new Set(['group', 'missing']), new Set(['exam']), range).map(e => e.id)
  assert.deepEqual(filter(groups), ['visible'])
  groups.set(group.id, { ...group, eventIds: ['visible'], eventChainIds: [] })
  assert.deepEqual(filter(groups), ['linked', 'direct'])
})

test('timeline reuses lanes for staggered events and never folds merely touching events', () => {
  const day = date('2026-11-18')
  const slot = (id: string, from: string, to: string) => event(id, date('2026-11-18', from), date('2026-11-18', to))
  const entries = [slot('b', '09:30', '11:00'), slot('c', '10:00', '12:00'), slot('a', '09:00', '10:00'), slot('d', '12:00', '13:00')]
  const layout = timelineLayout(entries, day)
  assert.deepEqual(layout.overflow, [])
  assert.deepEqual(layout.blocks.map(b => [b.event.id, b.left, b.width]), [['a', 0, 50], ['b', 50, 50], ['c', 0, 50], ['d', 0, 100]])
  entries.push({ ...slot('urgent', '09:45', '10:15'), priority: 1 })
  const crowded = timelineLayout(entries, day)
  assert.ok(crowded.blocks.some(b => b.event.id === 'urgent'))
  assert.equal(crowded.overflow[0].from, 570)
  const hiddenId = entries.find(e => !crowded.blocks.some(b => b.event.id === e.id))!.id
  assert.ok(timelineLayout(entries, day, hiddenId).blocks.some(b => b.event.id === hiddenId), 'Search and selection can reveal a folded event')
})
test('agenda pagination and clipping agree with the displayed day count', () => {
  const dateInView = date('2026-12-30')
  assert.equal(formatDate(pageDate(dateInView, 'agenda', 3, 1)), '2027-01-02')
  assert.deepEqual(calendarRange(dateInView, 'agenda', 3).map(d => formatDate(d)), ['2026-12-30', '2027-01-02'])
})

test('conflict windows list only events present at the same time', () => {
  const at = (hour: string) => date('2026-11-18', hour)
  const conflicts = getConflictingEvents([
    event('a', at('08:00'), at('10:00')), event('b', at('09:00'), at('11:00')),
    event('c', at('10:00'), at('12:00')), event('d', at('12:00'), at('13:00')),
  ])
  assert.deepEqual(conflicts.map(c => [c.startTime.getHours(), c.endTime.getHours(), c.eventIds]), [[9, 10, ['a','b']], [10, 11, ['b','c']]])
})
