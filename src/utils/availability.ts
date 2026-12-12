import { addDays, getStartOfDay } from './dateUtils'
import type { Event } from '../types/event'

type Busy = Pick<Event, 'id' | 'startTime' | 'endTime'>
export type Slot = { start: Date; end: Date }
const quarter = 15 * 60000

/** Local 08:00–22:00 windows; busy intervals are half-open, including hidden calendars. */
export function availableWeek(events: Iterable<Busy>, from: Date, minutes: number, earliest: Date, exceptId?: string) {
  const first = getStartOfDay(from)
  const until = addDays(first, 7)
  const busy = Array.from(events).filter(e => e.id !== exceptId && e.startTime < until && e.endTime > first)
    .sort((a, b) => +a.startTime - +b.startTime)
  const length = minutes * 60000
  return Array.from({ length: 7 }, (_, index) => {
    const day = addDays(first, index)
    const open = new Date(day).setHours(8)
    const close = new Date(day).setHours(22)
    const slots: Slot[] = []
    let cursor = Math.max(open, +earliest)
    // Advance past the union of overlapping events. Never round a busy end down.
    const addGap = (end: number) => {
      const start = open + Math.ceil((cursor - open) / quarter) * quarter
      for (let t = start; length > 0 && t + length <= end; t += quarter) {
        slots.push({ start: new Date(t), end: new Date(t + length) })
      }
    }
    for (const event of busy) {
      if (+event.startTime >= close || cursor >= close) break
      if (+event.endTime <= cursor) continue
      addGap(+event.startTime)
      cursor = Math.max(cursor, +event.endTime)
    }
    addGap(close)
    return { day, slots }
  })
}

export function nextAvailable(events: Iterable<Busy>, start: Date, minutes: number, now: Date, exceptId?: string) {
  const earliest = start > now ? start : now
  if (minutes <= 0 || minutes > 14 * 60) return
  return availableWeek(events, earliest, minutes, earliest, exceptId).find(item => item.slots.length)?.slots[0]
}
