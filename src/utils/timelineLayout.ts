import type { Event } from '../types/event'
import { addDays, getStartOfDay } from './dateUtils'

interface Slot {
  event: Event; from: number; to: number; continuesBefore: boolean; continuesAfter: boolean
}
interface Block extends Slot { left: number; width: number }
interface Overflow { from: number; to: number; hidden: number; ids: string[] }

// Reuse a lane as soon as an event ends. A chain of pairwise overlaps is not
// necessarily a three-way collision.
export function timelineLayout(events: Event[], date: Date, selected?: string) {
  const start = +getStartOfDay(date), end = +addDays(new Date(start), 1)
  const minute = (d: Date) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60
  const slots: Slot[] = events.filter(e => +e.startTime < end && +e.endTime > start).map(event => ({
    event, from: +event.startTime <= start ? 0 : minute(event.startTime), to: +event.endTime >= end ? 1440 : minute(event.endTime),
    continuesBefore: +event.startTime < start, continuesAfter: +event.endTime > end,
  }))
  const rank = (a: Slot, b: Slot) => Number(b.event.id === selected) - Number(a.event.id === selected)
    || b.event.priority - a.event.priority || a.from - b.from || a.event.id.localeCompare(b.event.id)
  slots.sort((a, b) => a.from - b.from || rank(a, b))
  const blocks: Block[] = [], overflow: Overflow[] = []
  let cluster: Slot[] = [], lastEnd = -1
  function place() {
    let active: Slot[] = []
    const hidden = new Set<Slot>()
    for (const slot of cluster) {
      active = active.filter(s => s.to > slot.from)
      active.push(slot)
      if (active.length === 3) hidden.add(active.sort(rank).pop()!)
    }
    const width = cluster.length === 1 ? 100 : hidden.size ? 39 : 50
    const until = [-1, -1]
    let run: Overflow | undefined
    for (const slot of cluster) {
      if (!hidden.has(slot)) {
        const lane = until[0] <= slot.from ? 0 : 1
        until[lane] = slot.to
        blocks.push({ ...slot, left: lane * width, width })
      } else if (run && slot.from < run.to) {
        run.to = Math.max(run.to, slot.to); run.hidden++
      } else {
        run = { from: slot.from, to: slot.to, hidden: 1, ids: [] }
        overflow.push(run)
      }
    }
  }
  for (const slot of slots) {
    if (slot.from >= lastEnd && cluster.length) { place(); cluster = []; lastEnd = -1 }
    cluster.push(slot); lastEnd = Math.max(lastEnd, slot.to)
  }
  if (cluster.length) place()
  for (const run of overflow) run.ids = slots.filter(s => s.from < run.to && s.to > run.from).map(s => s.event.id)
  return { blocks, overflow }
}
