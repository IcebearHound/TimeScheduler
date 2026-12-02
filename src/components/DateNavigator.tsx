import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, addMonths, formatDate, getMonthDays } from '../utils/dateUtils'

const month = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' })
const fullDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })

export default function DateNavigator({ date, onChoose }: { date: Date; onChoose: (date: Date) => void }) {
  const [cursor, setCursor] = useState(date)
  const [value, setValue] = useState(formatDate(date))
  const root = useRef<HTMLDivElement>(null)
  const focusGrid = useRef(false)
  const today = formatDate(new Date()), selected = formatDate(date), id = useId()
  useLayoutEffect(() => {
    const popup = root.current, anchor = popup?.parentElement
    if (!popup || !anchor) return
    const align = () => {
      const box = anchor.getBoundingClientRect()
      const left = Math.max(8, Math.min(box.right - popup.offsetWidth, window.innerWidth - popup.offsetWidth - 8))
      popup.style.left = (left - box.left) + 'px'
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(anchor.closest('header, .calendar-workspace-header') || anchor)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (focusGrid.current) root.current?.querySelector<HTMLButtonElement>('[data-cursor="true"]')?.focus({ preventScroll: true })
    focusGrid.current = false
  }, [cursor])
  return <div ref={root} className="toolbar-popover date-navigator" role="group" aria-label="日期导航">
    <div className="date-navigator-heading"><strong aria-live="polite">{month.format(cursor)}</strong>
      <button aria-label="日历上个月" onClick={() => setCursor(addMonths(cursor, -1))}><ChevronLeft size={16} /></button>
      <button aria-label="日历下个月" onClick={() => setCursor(addMonths(cursor, 1))}><ChevronRight size={16} /></button>
    </div>
    <div className="date-navigator-grid">
      {['一','二','三','四','五','六','日'].map(label => <small key={label} aria-hidden="true">{label}</small>)}
      {getMonthDays(cursor).map(day => {
        const key = formatDate(day), current = key === formatDate(cursor)
        return <button key={key} tabIndex={current ? 0 : -1} data-cursor={current} aria-pressed={key === selected} aria-current={key === today ? 'date' : undefined}
          aria-label={fullDate.format(day)} className={day.getMonth() !== cursor.getMonth() ? 'adjacent' : ''} onClick={() => onChoose(day)}
          onKeyDown={e => {
            const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
            if (offset === undefined) return
            e.preventDefault(); focusGrid.current = true; setCursor(addDays(day, offset))
          }}>{day.getDate()}</button>
      })}
    </div>
    <form className="date-jump" onSubmit={e => { e.preventDefault(); onChoose(new Date(value + 'T12:00:00')) }}>
      <label htmlFor={id}>选择日期</label>
      <input type="date" id={id} required value={value} onChange={e => {
        const v = e.target.value; setValue(v); if (v && e.target.validity.valid) setCursor(new Date(v + 'T12:00:00'))
      }} /><button className="header-primary" type="submit">前往</button>
    </form>
  </div>
}
