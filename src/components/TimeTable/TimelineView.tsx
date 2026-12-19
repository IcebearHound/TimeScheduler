import { useLayoutEffect, useMemo, useRef, useState, useEffect } from 'react'
import { Clock3, Moon, MoonStar, Sun, Sunrise } from 'lucide-react'
import useUIStore from '../../stores/uiStore'
import useLayoutStore from '../../stores/layoutStore'
import { calendarDays, eventsByDay } from '../../utils/calendarView'
import { isJumping } from '../../utils/scrollTarget'
import useNow from '../../utils/useNow'
import DayColumn from './DayColumn'
import TimeScale, { calendarSlotHeight } from './TimeScale'
import useCalendarEvents from './useCalendarEvents'
import { GridDragProvider } from './useGridDrag'
import { addDays } from '../../utils/dateUtils'
import { dayPeriods, needsEarlyHours } from '../../utils/timelineLayout'
import './timeline.css'

const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const periodIcons = { 0: MoonStar, 6: Sunrise, 12: Sun, 18: Moon }

function PeriodRuler({ firstHour }: { firstHour: number }) {
  const clock = (hour: number) => String(hour).padStart(2, '0') + ':00'
  return <div data-calendar-header className="period-ruler">
    {dayPeriods.map(({ hour, label }) => {
      if (hour < firstHour) return null
      const Icon = periodIcons[hour]
      return <div key={hour} data-period={hour}>
        <strong><Icon size={15} aria-hidden="true" />{label}</strong>
        <span>{clock(hour)}–{clock(hour + 6)}</span>
      </div>
    })}
  </div>
}

export default function TimelineView({ multiDay }: { multiDay: boolean }) {
  const [peek, setPeek] = useState(0)
  return <GridDragProvider setPeek={setPeek}>
    <TimelineGrid multiDay={multiDay} peek={peek} />
  </GridDragProvider>
}

function TimelineGrid({ multiDay, peek }: { multiDay: boolean; peek: number }) {
  const isMobile = useLayoutStore(s => s.isMobile)
  const horizontal = useUIStore(s => multiDay && s.timelineLayout === 'horizontal')
  const currentDate = useUIStore(s => s.currentDate)
  const dayCount = useUIStore(s => multiDay ? s.calendarDayCount : 1)
  const firstDay = useMemo(() => addDays(currentDate, peek), [currentDate, peek])
  const events = useCalendarEvents(firstDay, multiDay ? 'week' : 'day', dayCount)
  const days = useMemo(() => calendarDays(firstDay, dayCount), [firstDay, dayCount])
  const schedule = useMemo(() => eventsByDay(days, events), [days, events])
  const now = useNow()
  const today = now.toDateString()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [slotHeight, setSlotHeight] = useState(calendarSlotHeight)
  const [allHours, setAllHours] = useState(false)
  const ruler = useRef<HTMLDivElement>(null)
  const [rowWidth, setRowWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ruler.current
    if (!el) return
    setRowWidth(el.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => setRowWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [horizontal, isMobile])

  useEffect(() => {
    const resize = () => setSlotHeight(calendarSlotHeight())
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  useLayoutEffect(() => {
    if (scrollRef.current && !isJumping()) {
      scrollRef.current.scrollTop = horizontal ? 0 : (isMobile ? 6 : 7) * slotHeight - 12
      scrollRef.current.scrollLeft = 0
    }
  }, [currentDate, multiDay, slotHeight, isMobile, horizontal])

  const heading = (day: Date, count: number) => <button key={+day} className="timeline-day-heading"
    aria-current={day.toDateString() === today ? 'date' : undefined}
    title={`${count} 项日程`} aria-label={`查看${day.getMonth() + 1}月${day.getDate()}日，${count} 项日程`}
    onClick={() => { const ui = useUIStore.getState(); ui.setCurrentDate(day); ui.setViewMode('day') }}>
    <span>{weekdays[day.getDay()]}</span><strong>{day.getDate()}</strong>
  </button>

  const early = horizontal && needsEarlyHours(schedule, now)
  const firstHour = early || allHours ? 0 : 6
  const compact = horizontal && !isMobile && rowWidth < 560
  const step = compact ? 6 : rowWidth / (24 - firstHour) < 41 ? 3 : 2
  const ticks = (24 - firstHour) / step
  const nowPosition = (now.getHours() + now.getMinutes() / 60 - firstHour) / (24 - firstHour)
  const showTime = !compact && days.some(day => day.toDateString() === today)
  const rows = horizontal ? schedule.map(({events: items}) => {
    if (isMobile) return '1fr'
    const stacked = !compact && items.some((item, i) => i > 0 && item.startTime < items[i - 1].endTime)
    return stacked
      ? 'minmax(0, var(--stacked-row, 1.28fr))'
      : 'minmax(0, 1fr)'
  }) : []
  if (horizontal) return <div key="rows" ref={scrollRef} data-calendar-scroll data-layout="horizontal" role="region" aria-label="日程时间表" className="timeline-rows" data-step={isMobile ? undefined : step} data-compact={compact || undefined}
    style={{ gridTemplateRows: `var(--ruler-height) ${rows.join(' ')}` }}>
    {early ? <div className="row-corner"><Clock3 size={14} />24h</div> :
      <button className="row-corner" aria-pressed={allHours} aria-label="显示全天 24 小时" title={allHours ? '收起空闲的凌晨时段' : '展开 0 至 6 点'} onClick={() => setAllHours(!allHours)}><Clock3 size={14} />24h</button>}
    {isMobile ? <PeriodRuler firstHour={firstHour} /> : <div className="row-hours" data-calendar-header aria-hidden="true" ref={ruler}>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const tick = i / ticks
        const collision = showTime && Math.abs(tick - nowPosition) * rowWidth < (i === 0 || i === ticks ? 72 : 48)
        return <span key={i} hidden={collision} style={{ left: `${tick * 100}%` }}>{String(firstHour + i * step).padStart(2, '0')}:00</span>
      })}
      {showTime && <time style={{ left: `clamp(26px, ${nowPosition * 100}%, 100% - 26px)` }}>{now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>}
    </div>}
    {schedule.map(({day, events: items}) => <div key={+day} className="timeline-day-row">
      {heading(day, items.length)}
      <DayColumn date={day} events={items} slotHeight={slotHeight} now={now} rowWidth={rowWidth} firstHour={firstHour} compact={compact} />
    </div>)}
  </div>

  const grid = {
    gridTemplateColumns: `var(--calendar-time-width) repeat(${dayCount}, minmax(0, 1fr))`,
    minWidth: isMobile
      ? (dayCount > 3 ? dayCount * 122 + 52 : undefined)
      : (dayCount > 1 ? dayCount * 90 + 68 : undefined),
  }
  return <div key="columns" ref={scrollRef} data-calendar-scroll data-layout="vertical" role="region" aria-label="日程时间表" tabIndex={0} className="timeline-scroll h-full overflow-auto">
    {multiDay && <div data-calendar-header className="timeline-grid timeline-heading" style={grid}>
      <div aria-hidden="true" className="calendar-time-zone">时间</div>
      {schedule.map(({day, events: items}) => heading(day, items.length))}
    </div>}
    <div className="timeline-grid" style={grid}>
      <TimeScale slotHeight={slotHeight} />
      {schedule.map(({day, events: items}) => <DayColumn key={+day} date={day} events={items} slotHeight={slotHeight} now={now} />)}
    </div>
  </div>
}
