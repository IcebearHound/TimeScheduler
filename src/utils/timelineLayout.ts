import type { Event } from '../types/event'
import { addDays, getStartOfDay } from './dateUtils'

interface Slot {
  event: Event; from: number; to: number; continuesBefore: boolean; continuesAfter: boolean
}
interface Block extends Slot { left: number; width: number }
interface Overflow { from: number; to: number; hidden: number; ids: string[] }

export const dayPeriods = [
  { hour: 0, label: '凌晨' }, { hour: 6, label: '上午' },
  { hour: 12, label: '下午' }, { hour: 18, label: '晚上' },
] as const

// Start at 06:00 on a daytime-only schedule. Never crop an overnight event,
// a night shift, or the current time when today is visible.
export function needsEarlyHours(days: { day: Date; events: Event[] }[], now: Date) {
  return days.some(({day, events}) => {
    const six = new Date(day)
    six.setHours(6, 0, 0, 0)
    return (now >= day && now < six) || events.some(event => event.startTime < six)
  })
}

// A timed block must end where its event ends. For very short events
// anchor a plain text label at the start instead of drawing a longer block.
export function rowCaptions(blocks: Block[], width: number, firstHour: number) {
  const scale = width / ((24 - firstHour) * 60)
  const lanes = (block: Block) => block.width === 100 ? [0, 1] : [block.left ? 1 : 0]
  const positions = blocks.map(b => ({
    from: (b.from - firstHour * 60) * scale, to: (b.to - firstHour * 60) * scale,
    marker: (b.to - b.from) * scale < 60 || b.to - b.from < 45,
    limit: width, tracks: lanes(b),
  }))

  // Bound each caption by the next event on its own track, not by
  // simultaneous events on the other track.
  const next = [width, width]
  for (let i = positions.length - 1; i >= 0; i--) {
    const p = positions[i]
    p.limit = Math.min(...p.tracks.map(t => next[t]))
    // A deadline at the end of a busy day cannot use space to its
    // right. Keep its left gap clear of earlier, less constrained labels.
    const reserve = p.marker && p.limit - p.from < 48 ? 140 : 0
    for (const track of p.tracks) next[track] = p.from - 5 - reserve
  }

  const last = [0, 0]
  return positions.map(({ from, to, tracks, marker, limit }) => {
    const availableLeft = from - Math.max(...tracks.map(t => last[t]))
    const availableRight = Math.max(to, limit) - from
    const flip = marker && availableRight < 96 && availableLeft > availableRight
    const before = flip ? Math.min(140, availableLeft) : 0
    const after = marker && !flip ? Math.max(0, Math.min(140, availableRight) - (to - from)) : 0
    for (const track of tracks) last[track] = to + after + 5
    return { before, after, anchor: marker ? (flip ? 'end' : 'start') : undefined }
  })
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
  return { blocks, overflow, slots }
}

// Narrow displays keep a separate proportional time strip. Below it,
// use readable, chronological labels and keep a search result in view.
export function compactDay(slots: Slot[], width: number, selected?: string) {
  const count = Math.max(1, Math.floor((width - 4) / 96))
  if (slots.length <= count) return slots
  return visibleSlots(slots, Math.max(1, Math.floor((width - 48) / 94)), selected)
}

function visibleSlots(slots: Slot[], visible: number, selected?: string) {
  const chosen = slots.findIndex(slot => slot.event.id === selected)
  if (chosen < visible) return slots.slice(0, visible)
  return [...slots.slice(0, visible - 1), slots[chosen]]
}

// Use the clipped local start: a continuation from yesterday belongs to
// midnight. The strip above the cards still spans the full occupied interval.
export function periodCards(slots: Slot[], firstHour: number, selected?: string) {
  return dayPeriods.filter(p => p.hour >= firstHour).map(({ hour, label }) => {
    const items = slots.filter(s => s.from >= hour * 60 && s.from < (hour + 6) * 60)
    const visible = visibleSlots(items, 2, selected)
    return { hour, label, visible, hidden: items.length - visible.length }
  })
}
