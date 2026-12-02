/**
 * 事件工具函数
 */

import { reminderMinutes } from './reminderTime'
import { Event, EventConflict } from '../types/event'

export function getConflictingEvents(events: Event[]): EventConflict[] {
  // Report the exact intervals of simultaneous occupancy. Adjacent end/start
  // boundaries belong to different intervals, including at midnight.
  const edges: { at: number; enter: boolean; event: Event }[] = []
  for (const event of events) {
    if (!(event.endTime > event.startTime)) continue
    edges.push({ at: +event.startTime, enter: true, event }, { at: +event.endTime, enter: false, event })
  }
  edges.sort((a, b) => a.at - b.at)
  const active = new Map<string, Event>(), conflicts: EventConflict[] = []
  let previous = 0
  for (const { at, enter, event } of edges) {
    if (at > previous && active.size > 1) conflicts.push({
      eventIds: [...active.keys()], events: [...active.values()], startTime: new Date(previous), endTime: new Date(at),
    })
    if (enter) active.set(event.id, event); else active.delete(event.id)
    previous = at
  }
  return conflicts
}

export function eventsOverlap(event1: Event, event2: Event): boolean {
  return event1.startTime < event2.endTime && event1.endTime > event2.startTime
}

export function calculateEventDuration(event: Event): number {
  return event.endTime.getTime() - event.startTime.getTime()
}

export function isEventToday(event: Event, date: Date = new Date()): boolean {
  const eventDate = new Date(event.startTime)
  const today = new Date(date)
  return (
    eventDate.getFullYear() === today.getFullYear() &&
    eventDate.getMonth() === today.getMonth() &&
    eventDate.getDate() === today.getDate()
  )
}

export function isEventInWeek(event: Event, weekStartDate: Date): boolean {
  const weekEndDate = new Date(weekStartDate)
  weekEndDate.setDate(weekEndDate.getDate() + 7)
  return event.startTime < weekEndDate && event.endTime > weekStartDate
}

export function isEventInMonth(event: Event, year: number, month: number): boolean {
  const eventDate = new Date(event.startTime)
  return eventDate.getFullYear() === year && eventDate.getMonth() === month
}

export function getEventPositionInDay(event: Event): { top: number; height: number } {
  const dayStart = new Date(event.startTime)
  dayStart.setHours(0, 0, 0, 0)
  
  const relativeStart = event.startTime.getTime() - dayStart.getTime()
  const duration = event.endTime.getTime() - event.startTime.getTime()
  
  // 假设一天显示 8:00 - 22:00（14小时）
  const dayDurationMs = 14 * 60 * 60 * 1000
  const dayHeight = 840 // px
  
  const topPercent = (relativeStart / dayDurationMs) * 100
  const heightPercent = (duration / dayDurationMs) * 100
  
  return {
    top: Math.max(0, (topPercent / 100) * dayHeight),
    height: Math.max(20, (heightPercent / 100) * dayHeight),
  }
}

export function formatEventTime(event: Event): string {
  const start = new Date(event.startTime).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  })
  const end = new Date(event.endTime).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${start} - ${end}`
}

export function formatEventDate(event: Event): string {
  return new Date(event.startTime).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function getNextReminderTime(event: Event, reminderTime: string): Date | null {
  const now = new Date()
  const eventStart = new Date(event.startTime)
  
  // 如果事件已经开始，不提醒
  if (eventStart <= now) return null
  
  const reminderMs = getReminderMilliseconds(reminderTime)
  if (reminderMs === null) return null
  
  const reminderDate = new Date(eventStart.getTime() - reminderMs)
  return reminderDate > now ? reminderDate : null
}

export function getReminderMilliseconds(reminderTime: string): number | null {
  const minutes = reminderMinutes(reminderTime)
  return minutes === null ? null : minutes * 60000
}
