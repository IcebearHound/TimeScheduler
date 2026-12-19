import type { Event } from '../types/event'
import { addDays, getStartOfDay } from './dateUtils'

interface Slot {
  event: Event; from: number; to: number; continuesBefore: boolean; continuesAfter: boolean
}
interface Block extends Slot { left: number; width: number }
interface Overflow { from: number; to: number; hidden: number; ids: string[] }

// Start at 06:00 on a daytime-only schedule. Never crop an overnight event,
// a night shift, or the current time when today is visible.
export function needsEarlyHours(days: { day: Date; events: Event[] }[], now: Date) {
  return days.some(({day, events}) => {
    const six = new Date(day)
    six.setHours(6, 0, 0, 0)
    return (now >= day && now < six) || events.some(event => event.startTime < six)
  })
}

// The duration bar stays at the exact times. Let its caption use free space
// on either side. Neighbours share each gap, even in the two overlap lanes.
export function rowCaptions(blocks: Block[], width: number, firstHour: number) {
  const scale = width / ((24 - firstHour) * 60)
  const desired = Math.min(124, Math.max(82, width / 7))
  const captions = blocks.map(block => ({
    before: 0, after: 0, need: Math.max(0, desired - (block.to - block.from) * scale),
  }))
  const last = [-1, -1]
  for (let i = 0; i < blocks.length; ++i) {
    const block = blocks[i]
    const lanes = block.width === 100 ? [0, 1] : [block.left ? 1 : 0]
    const next = blocks[i + 1]
    const free = Math.max(0, ((next?.from ?? 1440) - block.to) * scale - 4)
    const neededBefore = Math.max(0, captions[i].need - free)
    let before = (block.from - firstHour * 60) * scale
    for (const lane of lanes) {
      const j = last[lane]
      if (j >= 0) {
        const gap = Math.max(0, (block.from - blocks[j].to) * scale - 4)
        // Equalise the remaining shortfall. A one-minute deadline at
        // midnight depends on this gap more than the two-hour class before it.
        const share = Math.min(gap, Math.max(0, (gap + captions[j].need - neededBefore) / 2))
        captions[j].after = Math.min(captions[j].after, share)
        before = Math.min(before, gap - captions[j].after)
      }
      last[lane] = i
    }
    const caption = captions[i]
    caption.before = Math.min(before, neededBefore)
    caption.need -= caption.before
    caption.after = Math.min(caption.need, (1440 - block.to) * scale)
  }
  return captions
}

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
