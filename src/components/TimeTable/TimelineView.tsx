import { useLayoutEffect, useMemo, useRef, useState, useEffect } from 'react'
import useUIStore from '../../stores/uiStore'
import useLayoutStore from '../../stores/layoutStore'
import { calendarDays, eventsByDay } from '../../utils/calendarView'
import { isJumping } from '../../utils/scrollTarget'
import useNow from '../../utils/useNow'
import DayColumn from './DayColumn'
import TimeScale, { calendarSlotHeight } from './TimeScale'
import useCalendarEvents from './useCalendarEvents'

const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export default function TimelineView({ multiDay }: { multiDay: boolean }) {
  const isMobile = useLayoutStore(s => s.isMobile)
  const currentDate = useUIStore(s => s.currentDate)
  const dayCount = useUIStore(s => multiDay ? s.calendarDayCount : 1)
  const events = useCalendarEvents(currentDate, multiDay ? 'week' : 'day', dayCount)
  const days = useMemo(() => calendarDays(currentDate, dayCount), [currentDate, dayCount])
  const schedule = useMemo(() => eventsByDay(days, events), [days, events])
  const now = useNow()
  const today = now.toDateString()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [slotHeight, setSlotHeight] = useState(calendarSlotHeight)

  useEffect(() => {
    const resize = () => setSlotHeight(calendarSlotHeight())
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  useLayoutEffect(() => {
    if (scrollRef.current && !isJumping()) {
      scrollRef.current.scrollTop = (isMobile ? 6 : 7) * slotHeight - 12
      scrollRef.current.scrollLeft = 0
    }
  }, [currentDate, multiDay, slotHeight, isMobile])

  const grid = {
    gridTemplateColumns: `var(--calendar-time-width) repeat(${dayCount}, minmax(0, 1fr))`,
    minWidth: isMobile
      ? (dayCount > 3 ? dayCount * 122 + 52 : undefined)
      : (dayCount > 1 ? dayCount * 90 + 68 : undefined),
  }
  return <div ref={scrollRef} data-calendar-scroll role="region" aria-label="日程时间表" tabIndex={0} className="timeline-scroll h-full overflow-auto">
    {multiDay && <div data-calendar-header className="timeline-grid timeline-heading" style={grid}>
      <div aria-hidden="true" className="calendar-time-zone">时间</div>
      {schedule.map(({day, events: items}) => {
        const isToday = day.toDateString() === today
        return <button key={+day} className="timeline-day-heading" aria-current={isToday ? 'date' : undefined}
          title={`${items.length} 项日程`} aria-label={`查看${day.getMonth() + 1}月${day.getDate()}日，${items.length} 项日程`}
          onClick={() => { const ui = useUIStore.getState(); ui.setCurrentDate(day); ui.setViewMode('day') }}>
          <strong>{weekdays[day.getDay()]}</strong><span>{day.getMonth() + 1}/{day.getDate()}</span>
        </button>
      })}
    </div>}
    <div className="timeline-grid" style={grid}>
      <TimeScale slotHeight={slotHeight} />
      {schedule.map(({day, events: items}) => <DayColumn key={+day} date={day} events={items} slotHeight={slotHeight} now={now} />)}
    </div>
  </div>
}
