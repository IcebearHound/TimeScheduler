import type { ViewMode } from '../types/calendar'
import type { Event, EventGroup } from '../types/event'
import { addDays, addMonths, getMonthDays, getStartOfDay } from './dateUtils'

export const DAY_COUNTS = [1, 3, 5, 7] as const

export function calendarDays(date: Date, count: number) {
  const start = getStartOfDay(date)
  return Array.from({ length: count }, (_, i) => addDays(start, i))
}

export function pageDate(date: Date, mode: ViewMode, count: number, direction: -1 | 1) {
  return mode === 'month' ? addMonths(date, direction) : addDays(date, direction * (mode === 'day' ? 1 : count))
}

export function calendarRange(date: Date, mode: ViewMode, count: number): [Date, Date] {
  if (mode !== 'month') {
    const start = getStartOfDay(date)
    return [start, addDays(start, mode === 'day' ? 1 : count)]
  }
  const days = getMonthDays(date)
  return [days[0], addDays(days[days.length - 1], 1)]
}

export function eventsByDay(days: Date[], events: Event[]) {
  const sorted = [...events].sort((a, b) => +a.startTime - +b.startTime || +a.endTime - +b.endTime || a.id.localeCompare(b.id))
  return days.map(day => {
    const end = addDays(day, 1)
    return { day, end, events: sorted.filter(event => event.startTime < end && event.endTime > day) }
  })
}

export function eventsInView(
  events: Iterable<Event>,
  groups: ReadonlyMap<string, EventGroup>,
  hiddenGroups: ReadonlySet<string>,
  hiddenTypes: ReadonlySet<string>,
  [start, end]: [Date, Date],
): Event[] {
  const hiddenEvents = new Set<string>()
  const hiddenChains = new Set<string>()
  for (const id of hiddenGroups) {
    const group = groups.get(id)
    group?.eventIds.forEach(id => hiddenEvents.add(id))
    group?.eventChainIds.forEach(id => hiddenChains.add(id))
  }
  return Array.from(events).filter(event =>
    event.startTime < end && event.endTime > start &&
    !hiddenTypes.has(event.typeId) && !hiddenEvents.has(event.id) && !hiddenChains.has(event.chainId),
  )
}
