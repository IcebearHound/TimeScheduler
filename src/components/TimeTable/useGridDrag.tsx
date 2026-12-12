import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { openNewEventAt } from '../../app/commands'
import useEventStore from '../../stores/eventStore'
import type { Event } from '../../types/event'
import { addDays, formatDate, getStartOfDay } from '../../utils/dateUtils'
import { cancelEventScroll } from '../../utils/scrollTarget'

type Gesture = { kind: 'create'; date: Date } | { kind: 'move' | 'top' | 'bottom'; event: Event; date: Date }
type Preview = { column: HTMLElement; start: Date; end: Date; day: Date; name: string; height: number }
const quarter = 15 * 60000
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

/** One pointer session for drawing, moving and resizing. The preview and commit share the same snapped interval. */
export default function useGridDrag() {
  const cleanup = useRef<() => void>()
  const [preview, setPreview] = useState<Preview>()
  const suppressClick = useRef(false)
  useEffect(() => () => cleanup.current?.(), [])

  function begin(pointer: ReactPointerEvent, gesture: Gesture) {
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
    const columns = [...scroll.querySelectorAll<HTMLElement>('[data-day-column]')]
    const index = columns.indexOf(column)
    const height = Number(column.dataset.slotHeight)
    const initial = column.getBoundingClientRect()
    const anchor = clamp(Math.round(4 * (y - initial.top) / height), 0, 96)
    const day = getStartOfDay(gesture.date)
    const at = (step: number) => {
      const d = new Date(day)
      d.setMinutes(step * 15)
      return d
    }
    let latest: PointerEvent
    let timer: number | undefined
    let velocity = 0
    let active = false
    const range = (p: PointerEvent): Preview => {
      const box = column.getBoundingClientRect()
      const delta = Math.round(4 * (p.clientY - y + initial.top - box.top) / height)
      if (gesture.kind === 'create') {
        const edge = clamp(Math.round(4 * (p.clientY - box.top) / height), 0, 96)
        const from = Math.min(95, anchor, edge), to = Math.max(anchor, edge, from + 1)
        return { start: at(from), end: at(to), name: '新建日程', day, column, height }
      }
      const { name, startTime, endTime } = gesture.event
      if (gesture.kind === 'move') {
        const offset = clamp(Math.round((p.clientX - x + initial.left - box.left) / box.width), -index, columns.length - index - 1)
        const start = addDays(startTime, offset)
        start.setMinutes(start.getMinutes() + delta * 15)
        const end = new Date(+start + (+endTime - +startTime))
        return { column: columns[index + offset], name, day: addDays(day, offset), start, end, height }
      }
      const start = gesture.kind === 'top' ? new Date(Math.min(+endTime - quarter, +startTime + delta * quarter)) : startTime
      const end = gesture.kind === 'bottom' ? new Date(Math.max(+startTime + quarter, +endTime + delta * quarter)) : endTime
      return { start, end, name, column, day, height }
    }
    const move = (p: PointerEvent) => {
      if (p.pointerId !== pointerId) return
      if (!active && Math.hypot(p.clientX - x, p.clientY - y) < 5) return
      active = true
      latest = p
      setPreview(range(p))
      const bounds = scroll.getBoundingClientRect()
      const header = scroll.querySelector('[data-calendar-header]')?.clientHeight || 0
      velocity = p.clientY < bounds.top + header + 24 ? -6 : p.clientY > bounds.bottom - 24 ? 6 : 0
      if (velocity && timer === undefined) timer = window.setInterval(() => {
        const before = scroll.scrollTop
        scroll.scrollTop += velocity
        if (before !== scroll.scrollTop) setPreview(range(latest))
      }, 16)
      if (!velocity) { window.clearInterval(timer); timer = undefined }
    }
    const up = (p: PointerEvent) => {
      if (p.pointerId !== pointerId) return
      cancel()
      if (!active) return
      const bounds = scroll.getBoundingClientRect()
      if (p.clientX < bounds.left || p.clientX > bounds.right || p.clientY < bounds.top || p.clientY > bounds.bottom) return
      const { start, end } = range(p)
      if (gesture.kind === 'create') {
        if (end > start) openNewEventAt(start, (+end - +start) / 60000)
      } else {
        const store = useEventStore.getState()
        const current = store.getEvent(gesture.event.id)
        if (!current || +current.startTime !== +gesture.event.startTime || +current.endTime !== +gesture.event.endTime) return
        if (+start === +current.startTime && +end === +current.endTime) return
        if (gesture.kind === 'move') store.moveEvent(current.id, start, end)
        else store.updateEvent(current.id, { startTime: start, endTime: end })
      }
    }
    const escape = (key: KeyboardEvent) => { if (key.key === 'Escape') { key.preventDefault(); cancel() } }
    const cancel = () => {
      window.clearInterval(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape, true)
      cleanup.current = undefined
      suppressClick.current = active
      setPreview(undefined)
    }
    cleanup.current = cancel
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape, true)
  }

  return { begin, suppressClick, ghost: preview && createPortal(<GridPreview {...preview} />, preview.column) }
}

function GridPreview({ start, end, day, name, height }: Preview) {
  const position = (t: Date) => t < day ? 0 : t >= addDays(day, 1) ? 24 * height : (t.getHours() + t.getMinutes() / 60) * height
  return <div className="grid-preview" style={{ top: position(start), height: Math.max(16, position(end) - position(start)) }}>
    <span>{formatDate(start, 'HH:mm')} – {formatDate(end, 'HH:mm')}</span>
    <strong>{name}</strong>
  </div>
}
