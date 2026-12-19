import useEventStore from '../stores/eventStore'
import useUIStore from '../stores/uiStore'
import { addDays, formatDate } from '../utils/dateUtils'
import { calendarRange } from '../utils/calendarView'
import { scrollToEventBlock } from '../utils/scrollTarget'

/** Keep the visible weekday in place for a cross-week drop and preserve duration. */
export function moveCalendarEvent(id: string, start: Date, shift: number) {
  const store = useEventStore.getState()
  const event = store.getEvent(id)
  if (!event || +event.startTime === +start) return
  const end = new Date(+start + (+event.endTime - +event.startTime))
  store.moveEvent(id, start, end)
  const ui = useUIStore.getState()
  const target = addDays(ui.currentDate, shift)
  const [from, until] = calendarRange(target, ui.viewMode, ui.calendarDayCount)
  const outside = start >= until || end <= from
  if (shift || outside) {
    ui.setCurrentDate(outside ? start : target)
    ui.setFlashEventId(id)
    scrollToEventBlock(id)
    ui.addToast(`已移至 ${formatDate(start, 'MM/DD HH:mm')} · ${event.name}`)
  }
}

export function openNewEvent() {
  const day = new Date(useUIStore.getState().currentDate)
  const now = new Date()
  if (day.toDateString() === now.toDateString()) day.setHours(now.getHours(), now.getMinutes(), 0, 0)
  else day.setHours(9, 0, 0, 0)
  openNewEventAt(day, 120)
}

export function openNewEventAt(start: Date, minutes = 60) {
  const ui = useUIStore.getState()
  ui.setSelectedEvent(undefined)
  ui.clearMultiSelect()
  ui.setIsEventPanelOpen(true, { start, end: new Date(+start + minutes * 60_000) })
}

export function runHistory(direction: 'undo' | 'redo') {
  const store = useEventStore.getState()
  if (!(direction === 'undo' ? store.canUndo : store.canRedo)) return
  store[direction]()
  const { lastRedoAction, lastUndoAction, lastAffected } = useEventStore.getState()
  const undo = direction === 'undo'
  useUIStore.getState().addToast(
    `${undo ? '已撤销' : '已重做'}：${(undo ? lastRedoAction : lastUndoAction) || '操作'}`,
    undo ? '重做' : '撤销',
    () => useEventStore.getState()[undo ? 'redo' : 'undo'](),
    lastAffected,
  )
}

export function showEventOverlaps(id: string) {
  const store = useEventStore.getState(), event = store.getEvent(id)
  if (!event) return
  const conflicts = store.getAllEvents().filter(other => other.id !== id && other.startTime < event.endTime && other.endTime > event.startTime)
    .map(other => ({ eventIds: [id, other.id], events: [event, other], startTime: new Date(Math.max(+event.startTime, +other.startTime)), endTime: new Date(Math.min(+event.endTime, +other.endTime)) }))
  const ui = useUIStore.getState()
  if (!conflicts.length) { ui.addToast('这个时段已没有重叠日程'); return }
  ui.setConflictConflicts(conflicts)
  ui.setIsConflictDialogOpen(true)
}
