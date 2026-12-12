import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { getWeekDays, isSameDay } from '../utils/dateUtils'
import { eventsByDay } from '../utils/calendarView'
import useCalendarEvents from './TimeTable/useCalendarEvents'
import useNow from '../utils/useNow'
import useUIStore from '../stores/uiStore'
import AccountMenu from './AccountMenu'
import { CalendarFilter, CalendarRangeOptions, DateJump, FindTime, StandardWeek, useCalendarNavigation, ViewSwitch } from './CalendarToolbar'

function DayStrip() {
  const date = useUIStore(s => s.currentDate)
  const now = useNow()
  const days = getWeekDays(date)
  const events = useCalendarEvents(days[0], 'week', 7)
  return <div className="mobile-week" role="group" aria-label="本周日期">
    {eventsByDay(days, events).map(({day, events}) => <button key={+day} aria-current={isSameDay(day, now) ? 'date' : undefined}
      aria-pressed={isSameDay(date, day)} aria-label={day.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }) + '，' + events.length + ' 项日程'}
      onClick={() => useUIStore.getState().setCurrentDate(day)}>
      <span>{isSameDay(day, now) ? '今' : '日一二三四五六'[day.getDay()]}</span>
      <strong>{day.getDate()}</strong>{!!events.length && <i />}
    </button>)}
  </div>
}

export default function MobileHeader() {
  const nav = useCalendarNavigation()
  return <header className="mobile-header">
    <div className="mobile-period">
      <button aria-label="上一页" className="mobile-icon-button" onClick={() => nav.move(-1)}><ChevronLeft size={20} /></button>
      <DateJump title={nav.title} mobile />
      <button aria-label="下一页" className="mobile-icon-button" onClick={() => nav.move(1)}><ChevronRight size={20} /></button>
      <button aria-label="搜索" className="mobile-icon-button" onClick={() => useUIStore.getState().setIsSearchOpen(true)}><Search size={19} /></button>
      <AccountMenu mobile />
    </div>
    <div className="mobile-calendar-tools">
      <ViewSwitch mobile />
      <button aria-label="回到今天" className="calendar-control" onClick={nav.today}>今天</button>
      <FindTime />
      <CalendarFilter />
    </div>
    {nav.view === 'day' ? <DayStrip /> : <div className="mobile-range"><CalendarRangeOptions mobile /><StandardWeek /></div>}
  </header>
}
