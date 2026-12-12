import { useId, useMemo, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import useEventStore from '../stores/eventStore'
import useUIStore from '../stores/uiStore'
import useNow from '../utils/useNow'
import { eventsByDay } from '../utils/calendarView'
import useCalendarEvents from './TimeTable/useCalendarEvents'
import { addDays, addMonths, formatDate, getMonthDays } from '../utils/dateUtils'

const month = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' })
const fullDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })

export function SidebarCalendar() {
  const date = useUIStore(s => s.currentDate)
  const choose = useUIStore(s => s.setCurrentDate)
  return <DateNavigator date={date} onChoose={choose} inline />
}

export default function DateNavigator({ date, onChoose, inline = false }: { date: Date; onChoose: (date: Date) => void; inline?: boolean }) {
  const [cursor, setCursor] = useState(date)
  const [value, setValue] = useState(formatDate(date))
  const root = useRef<HTMLDivElement>(null)
  const focusGrid = useRef(false)
  const count = useUIStore(s => s.viewMode === 'week' || s.viewMode === 'agenda' ? s.calendarDayCount : 1)
  const rangeEnd = formatDate(addDays(date, count - 1))
  const events = useCalendarEvents(cursor, 'month')
  const days = useMemo(() => eventsByDay(getMonthDays(cursor), events), [cursor, events])
  const populated = useEventStore(s => s.events.size > 0)
  const [folded, setCollapsed] = useState<boolean>()
  const collapsed = inline && (folded ?? populated)
  useLayoutEffect(() => { if (inline) setCursor(date) }, [inline, date])
  const today = formatDate(useNow()), selected = formatDate(date), id = useId()
  useLayoutEffect(() => {
    if (inline) return
    // Popups stay within the viewport as the side panels resize.
    const popup = root.current, anchor = popup?.parentElement
    if (!popup || !anchor) return
    const align = () => {
      const box = anchor.getBoundingClientRect()
      const left = Math.max(8, Math.min(box.left, window.innerWidth - popup.offsetWidth - 8))
      popup.style.left = (left - box.left) + 'px'
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(anchor.closest('header, .calendar-workspace-header') || anchor)
    return () => observer.disconnect()
  }, [inline])
  useLayoutEffect(() => {
    if (focusGrid.current) root.current?.querySelector<HTMLButtonElement>('[data-cursor="true"]')?.focus({ preventScroll: true })
    focusGrid.current = false
  }, [cursor])
  return <div ref={root} className={inline ? 'sidebar-calendar' : 'toolbar-popover date-navigator'} role="group" aria-label={inline ? '迷你月历' : '日期导航'}>
    <div className="date-navigator-heading">
      {inline ? <button className="month-toggle" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
        {month.format(cursor)}<ChevronDown size={15} className={collapsed ? '-rotate-90' : ''} />
      </button> : <strong aria-live="polite">{month.format(cursor)}</strong>}
      {!collapsed && <>
        <button aria-label={inline ? '迷你月历上个月' : '日历上个月'} onClick={() => setCursor(addMonths(cursor, -1))}><ChevronLeft size={16} /></button>
        <button aria-label={inline ? '迷你月历下个月' : '日历下个月'} onClick={() => setCursor(addMonths(cursor, 1))}><ChevronRight size={16} /></button>
      </>}
    </div>
    {!collapsed && <div data-visible-month={formatDate(cursor, 'YYYY-MM')} className="date-navigator-grid">
      {['一','二','三','四','五','六','日'].map(label => <small key={label} aria-hidden="true">{label}</small>)}
      {days.map(({day, events}) => {
        const key = formatDate(day), current = key === formatDate(cursor)
        return <button key={key} tabIndex={current ? 0 : -1} data-cursor={current} aria-pressed={key === selected} aria-current={key === today ? 'date' : undefined}
          aria-label={fullDate.format(day) + (events.length ? '，' + events.length + ' 项日程' : '')}
          data-in-range={key >= selected && key <= rangeEnd} data-has-events={events.length > 0}
          className={day.getMonth() !== cursor.getMonth() ? 'adjacent' : ''} onClick={() => onChoose(day)}
          onKeyDown={e => {
            const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
            if (offset === undefined) return
            e.preventDefault(); focusGrid.current = true; setCursor(addDays(day, offset))
          }}>{day.getDate()}</button>
      })}
    </div>}
    {!inline && <form className="date-jump" onSubmit={e => { e.preventDefault(); onChoose(new Date(value + 'T12:00:00')) }}>
      <label htmlFor={id}>选择日期</label>
      <input type="date" id={id} required value={value} onChange={e => {
        const v = e.target.value; setValue(v); if (v && e.target.validity.valid) setCursor(new Date(v + 'T12:00:00'))
      }} /><button className="header-primary" type="submit">前往</button>
    </form>}
  </div>
}
