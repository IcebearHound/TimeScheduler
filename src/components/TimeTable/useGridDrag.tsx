import { createContext, useCallback, useContext, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { moveCalendarEvent, openNewEventAt } from '../../app/commands'
import useEventStore from '../../stores/eventStore'
import useUIStore from '../../stores/uiStore'
import type { Event } from '../../types/event'
import { addDays, formatDate, getStartOfDay } from '../../utils/dateUtils'
import { cancelEventScroll } from '../../utils/scrollTarget'

type Gesture = { kind: 'create'; date: Date } | { kind: 'move' | 'top' | 'bottom'; event: Event; date: Date }
type Interval = { start: Date; end: Date; day: Date; column: HTMLElement; name: string }
type WeekRail = { box: DOMRect; original: Date; target: number; peek: number }
type Preview = { slot?: Interval; rail?: WeekRail }
type Begin = (e: ReactPointerEvent, gesture: Gesture, click: { current: boolean }) => void
const GridContext = createContext<Begin | null>(null)
const quarter = 15 * 60000
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

export default function useGridDrag() {
  const begin = useContext(GridContext)
  const suppressClick = useRef(false)
  return { suppressClick, begin: (e: ReactPointerEvent, gesture: Gesture) => begin?.(e, gesture, suppressClick) }
}

// The session belongs to the grid, not a card: previewing another week
// unmounts the source event before the user has chosen a destination.
export function GridDragProvider({ setPeek, children }: { setPeek: (days: number) => void; children: ReactNode }) {
  const cleanup = useRef<() => void>()
  const [preview, setPreview] = useState<Preview>()
  useEffect(() => () => cleanup.current?.(), [])

  const begin = useCallback<Begin>((pointer, gesture, suppressClick) => {
    if (pointer.button !== 0 || !pointer.isPrimary) return
    const column = pointer.currentTarget.closest<HTMLElement>('[data-day-column]')
    const scroll = column?.closest<HTMLElement>('[data-calendar-scroll]')
    if (!column || !scroll) return
    cleanup.current?.()
    cancelEventScroll()
    scroll.scrollTo({ top: scroll.scrollTop, left: scroll.scrollLeft, behavior: 'instant' })
    pointer.preventDefault()
    pointer.stopPropagation()
    suppressClick.current = false
    const { clientX: x, clientY: y, pointerId } = pointer
    const horizontal = scroll.dataset.layout === 'horizontal'
    const columns = () => [...scroll.querySelectorAll<HTMLElement>('[data-day-column]')]
    const index = columns().indexOf(column)
    const initial = column.getBoundingClientRect()
    const firstHour = Number(column.dataset.firstHour)
    const hour = horizontal ? initial.width / (24 - firstHour) : Number(column.dataset.slotHeight)
    const day = getStartOfDay(gesture.date)
    const origin = useUIStore.getState().currentDate
    const workbench = scroll.closest('main')
    const toolbar = workbench?.querySelector('.calendar-toolbar') ?? workbench?.querySelector('.workspace-overview')
    const step = (px: number) => Math.round(4 * px / hour)
    const anchor = clamp(firstHour * 4 + step(horizontal ? x - initial.left : y - initial.top), 0, 96)
    const at = (n: number) => {
      const d = new Date(day)
      d.setMinutes(n * 15)
      return d
    }
    let latest: PointerEvent
    let timer: number | undefined
    let hover: number | undefined
    let velocity = 0, target = 0, peek = 0
    let active = false
    const range = (p: PointerEvent, week: number): Interval => {
      const cells = columns()
      const box = cells[index].getBoundingClientRect()
      const rowStart = Number(cells[index].dataset.firstHour)
      const cursor = rowStart + (p.clientX - box.left) * (24 - rowStart) / box.width
      const delta = horizontal ? Math.round(4 * (cursor - firstHour - (x - initial.left) / hour)) : step(p.clientY - y + initial.top - box.top)
      if (gesture.kind === 'create') {
        const edge = clamp(horizontal ? Math.round(cursor * 4) : step(p.clientY - box.top), firstHour * 4, 96)
        const from = Math.min(95, anchor, edge), to = Math.max(anchor, edge, from + 1)
        return { start: at(from), end: at(to), name: '新建日程', day, column }
      }
      const { name, startTime, endTime } = gesture.event
      if (gesture.kind === 'move') {
        // In a short viewport rows with simultaneous events can be taller.
        const targetIndex = horizontal
          ? cells.findIndex(cell => p.clientY < cell.getBoundingClientRect().bottom + 0.5)
          : index + Math.round((p.clientX - x + initial.left - box.left) / box.width)
        const offset = week ? 0 : clamp(horizontal && targetIndex < 0 ? cells.length - 1 : targetIndex, 0, cells.length - 1) - index
        const shift = week || peek + offset
        const start = addDays(startTime, shift)
        if (!week) start.setMinutes(start.getMinutes() + delta * 15)
        const end = new Date(+start + (+endTime - +startTime))
        return { column: cells[index + offset], name, day: addDays(day, shift), start, end }
      }
      const start = gesture.kind === 'top' ? new Date(Math.min(+endTime - quarter, +startTime + delta * quarter)) : startTime
      const end = gesture.kind === 'bottom' ? new Date(Math.max(+startTime + quarter, +endTime + delta * quarter)) : endTime
      return { start, end, name, column, day }
    }
    const inside = (p: PointerEvent, rect: DOMRect) => p.clientX >= rect.left && p.clientX <= rect.right && p.clientY >= rect.top && p.clientY <= rect.bottom
    const railAt = (p: PointerEvent): WeekRail | undefined => {
      if (gesture.kind !== 'move' || !toolbar) return
      const box = toolbar.getBoundingClientRect()
      const target = inside(p, box) ? (p.clientX < box.left + box.width / 2 ? -7 : 7) : 0
      return { box, original: gesture.event.startTime, target, peek }
    }
    const valid = () => scroll.isConnected && useUIStore.getState().currentDate === origin && !!columns()[index]
    const move = (p: PointerEvent) => {
      if (p.pointerId !== pointerId) return
      if (!active && Math.hypot(p.clientX - x, p.clientY - y) < 5) return
      if (!valid()) return cancel()
      // Keep receiving touch updates if a week preview unmounts the pressed card.
      if (!active && p.pointerType === 'touch' && p.buttons) scroll.setPointerCapture(pointerId)
      active = true
      latest = p
      const rail = railAt(p)
      if (rail && rail.target !== target) {
        target = rail.target
        window.clearTimeout(hover)
        if (target && target !== peek) hover = window.setTimeout(() => {
          peek = target
          setPeek(peek)
          setPreview({ rail: { ...rail, peek } })
        }, 550)
      }
      setPreview({ slot: target ? undefined : range(p, 0), rail })
      const bounds = scroll.getBoundingClientRect()
      const header = scroll.querySelector('[data-calendar-header]')?.clientHeight || 0
      velocity = horizontal || target ? 0 : p.clientY < bounds.top + header + 24 ? -6 : p.clientY > bounds.bottom - 24 ? 6 : 0
      if (velocity && timer === undefined) timer = window.setInterval(() => {
        if (!valid()) return cancel()
        const before = scroll.scrollTop
        scroll.scrollTop += velocity
        if (before !== scroll.scrollTop) setPreview({ slot: range(latest, 0), rail: railAt(latest) })
      }, 16)
      if (!velocity) { window.clearInterval(timer); timer = undefined }
    }
    const up = (p: PointerEvent) => {
      if (p.pointerId !== pointerId) return
      const week = railAt(p)?.target || 0
      const drop = active && valid() && (week || inside(p, scroll.getBoundingClientRect())) ? range(p, week) : undefined
      cancel()
      if (!drop) return
      const { start, end } = drop
      if (gesture.kind === 'create') {
        if (end > start) openNewEventAt(start, (+end - +start) / 60000)
      } else {
        const store = useEventStore.getState()
        const current = store.getEvent(gesture.event.id)
        if (!current || +current.startTime !== +gesture.event.startTime || +current.endTime !== +gesture.event.endTime) return
        if (+start === +current.startTime && +end === +current.endTime) return
        if (gesture.kind === 'move') moveCalendarEvent(current.id, start, week || peek)
        else store.updateEvent(current.id, { startTime: start, endTime: end })
      }
    }
    const escape = (key: KeyboardEvent) => { if (key.key === 'Escape') { key.preventDefault(); cancel() } }
    const cancel = () => {
      window.clearInterval(timer)
      window.clearTimeout(hover)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape, true)
      cleanup.current = undefined
      suppressClick.current = active
      setPeek(0)
      setPreview(undefined)
    }
    cleanup.current = cancel
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape, true)
  }, [setPeek])

  return <GridContext.Provider value={begin}>
    {children}
    {preview?.slot && createPortal(<GridPreview {...preview.slot} />, preview.slot.column)}
    {preview?.rail && createPortal(<WeekTargets {...preview.rail} />, document.body)}
  </GridContext.Provider>
}

function WeekTargets({ box, original, target, peek }: WeekRail) {
  return <div className="week-targets" style={{ top: box.top, left: box.left, width: box.width, height: box.height }}>
    {[-7, 7].map(days => <div key={days} data-week-drop={days} data-active={target === days}>
      {days < 0 && <ArrowLeft size={16} />}
      <strong>{days < 0 ? '上周' : '下周'}</strong>
      <span>{formatDate(addDays(original, days), 'MM/DD HH:mm')}</span>
      <small>{peek === days ? '已预览，可拖回时间表选时段' : '松开移至同一时间，停留预览'}</small>
      {days > 0 && <ArrowRight size={16} />}
    </div>)}
  </div>
}

function GridPreview({ start, end, day, name, column }: Interval) {
  const horizontal = column.closest('[data-calendar-scroll]')?.getAttribute('data-layout') === 'horizontal'
  const firstHour = Number(column.dataset.firstHour)
  const position = (t: Date) => t < day ? 0 : t >= addDays(day, 1) ? 100 :
    clamp((t.getHours() - firstHour + t.getMinutes() / 60) * 100 / (24 - firstHour), 0, 100)
  const from = position(start), size = position(end) - from
  return <div className="grid-preview" style={horizontal ? { left: `${from}%`, width: `${size}%` } : { top: `${from}%`, height: `${size}%` }}>
    <span style={horizontal && from > 65 ? { left: 'auto', right: 0 } : undefined}>{formatDate(start, 'MM/DD HH:mm')} – {formatDate(end, 'HH:mm')}</span>
    <strong>{name}</strong>
  </div>
}
