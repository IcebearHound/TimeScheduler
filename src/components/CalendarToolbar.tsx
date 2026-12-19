import { useState } from 'react'
import { createPortal } from 'react-dom'
import AvailabilityDialog from './AvailabilityDialog'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, Columns, Filter, Rows } from 'lucide-react'
import DateNavigator from './DateNavigator'
import useUIStore from '../stores/uiStore'
import type { ViewMode } from '../types/calendar'
import { addDays, getStartOfWeek } from '../utils/dateUtils'
import { DAY_COUNTS, pageDate } from '../utils/calendarView'
import { cancelEventScroll } from '../utils/scrollTarget'
import EventChainFilter from './EventChainFilter'
import useToolbarPopup from './useToolbarPopup'

const views: { id: ViewMode; label: string; mobileLabel: string }[] = [
  { id: 'day', label: '日', mobileLabel: '日程' },
  { id: 'week', label: '多日', mobileLabel: '多日' },
  { id: 'month', label: '月', mobileLabel: '月览' },
  { id: 'agenda', label: '列表', mobileLabel: '列表' },
]
const periods = { day: '天', week: '时段', month: '月', agenda: '时段' }
const monthDay = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' })
const fullMonth = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' })
const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'long' })

function showDate(date: Date) {
  cancelEventScroll()
  useUIStore.getState().setCurrentDate(date)
}

export function useCalendarNavigation() {
  const date = useUIStore(s => s.currentDate)
  const view = useUIStore(s => s.viewMode)
  const count = useUIStore(s => s.calendarDayCount)
  const end = addDays(date, count - 1)
  const year = new Date().getFullYear()
  const dayLabel = (d: Date) => (d.getFullYear() === year ? '' : d.getFullYear() + '年') + monthDay.format(d)
  const rangeEnd = date.getFullYear() === end.getFullYear() ? monthDay.format(end) : dayLabel(end)
  const range = count === 1 ? dayLabel(date) : `${dayLabel(date)} – ${rangeEnd}`
  const title = view === 'month' ? fullMonth.format(date) : view === 'day' ? `${dayLabel(date)} · ${weekday.format(date)}` : range
  const shortDate = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`
  const multiple = (view === 'week' || view === 'agenda') && count > 1
  const compactRange = multiple ? `${shortDate(date)}–${shortDate(end)}` : monthDay.format(date)
  const showYear = date.getFullYear() !== year || (multiple && end.getFullYear() !== year)
  const shortTitle = view === 'month' ? title : showYear ? `${date.getFullYear()}年\n${compactRange}` : compactRange
  return { view, title, shortTitle, move: (direction: -1 | 1) => showDate(pageDate(date, view, count, direction)), today: () => showDate(new Date()) }
}

export function ViewSwitch({ mobile = false }: { mobile?: boolean }) {
  const view = useUIStore(s => s.viewMode)
  const setView = useUIStore(s => s.setViewMode)
  return <div role="group" aria-label="日历视图" className="view-switch">
    {views.map(mode => <button key={mode.id} aria-pressed={view === mode.id} onClick={() => setView(mode.id)}>{mobile ? mode.mobileLabel : mode.label}</button>)}
  </div>
}

export function DateJump({ title, compactTitle }: { title: string; compactTitle?: string }) {
  const date = useUIStore(s => s.currentDate)
  const popup = useToolbarPopup()
  return <div ref={popup.root} className="relative date-popup-anchor">
    <h2 aria-label={title}><button {...popup.triggerProps} aria-label="跳转到日期" title="跳转到日期" className="period-title">
      <span data-calendar-period>{title}</span>
      {compactTitle && <span className="compact-date">{compactTitle}</span>}
      <ChevronDown size={16} aria-hidden="true" />
    </button></h2>
    {popup.open && <DateNavigator date={date} onChoose={day => { showDate(day); popup.close() }} />}
  </div>
}

export function FindTime() {
  const [open, setOpen] = useState(false)
  return <>
    <button className="calendar-control find-time" aria-label="找空档" title="查找空闲时间" onClick={() => setOpen(true)}><Clock size={16} aria-hidden="true" /><span>找空档</span></button>
    {open && createPortal(<AvailabilityDialog onClose={() => setOpen(false)} />, document.body)}
  </>
}

export function CalendarFilter() {
  const popup = useToolbarPopup()
  const hidden = useUIStore(s => s.filterTypeIds.size + s.hiddenGroupIds.size)
  return <div ref={popup.root} className="relative">
    <button aria-label="筛选日历" title="筛选日历" className="calendar-control" {...popup.triggerProps}>
      <Filter size={17} aria-hidden="true" />
      {!!hidden && <span className="filter-indicator" aria-hidden="true" />}
    </button>
    {popup.open && <div className="toolbar-popover calendar-filter-popup p-2">
      <p className="px-2 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">显示的事件类型</p>
      <EventChainFilter />
    </div>}
  </div>
}

function showStandardWeek() {
  const ui = useUIStore.getState()
  ui.setCalendarDayCount(7)
  showDate(getStartOfWeek(ui.currentDate))
  ui.setViewMode(ui.viewMode === 'agenda' ? 'agenda' : 'week')
}

export function CalendarRangeOptions({ mobile = false }: { mobile?: boolean }) {
  const view = useUIStore(s => s.viewMode)
  const count = useUIStore(s => s.calendarDayCount)
  const setCount = useUIStore(s => s.setCalendarDayCount)
  const layout = useUIStore(s => s.timelineLayout)
  const setLayout = useUIStore(s => s.setTimelineLayout)
  if (view === 'day' || view === 'month') return null
  return <div className="calendar-range-options">
    {view === 'week' && <div role="group" aria-label="时间表布局" className="layout-switch">
      <button title="横版，每天一行" aria-label="横版" aria-pressed={layout === 'horizontal'} onClick={() => setLayout('horizontal')}><Rows size={16} /><span>横版</span></button>
      <button title="竖版，每天一列" aria-label="竖版" aria-pressed={layout === 'vertical'} onClick={() => setLayout('vertical')}><Columns size={16} /><span>竖版</span></button>
    </div>}
    {!mobile && <div role="group" aria-label="显示天数" className="day-count-switch">
      {DAY_COUNTS.map(n => <button key={n} aria-pressed={n === count} onClick={() => setCount(n)}>{n}天</button>)}
    </div>}
    <select aria-label="显示天数" className="calendar-control" value={count}
      onChange={e => e.target.value === 'week' ? showStandardWeek() : setCount(Number(e.target.value))}>
      {DAY_COUNTS.map(n => <option key={n} value={n}>{mobile ? `${n}天` : `显示 ${n} 天`}</option>)}
      {mobile && <option value="week">标准周</option>}
    </select>
  </div>
}

export function StandardWeek() {
  return <button className="calendar-control standard-week" onClick={showStandardWeek}><CalendarDays size={15} aria-hidden="true" /><span>标准周</span></button>
}

export default function CalendarToolbar() {
  const nav = useCalendarNavigation()
  return <div className="calendar-toolbar">
    <div className="calendar-period">
      <DateJump title={nav.title} />
      <button aria-label={`上一${periods[nav.view]}`} className="calendar-control" onClick={() => nav.move(-1)}><ChevronLeft size={19} /></button>
      <button aria-label={`下一${periods[nav.view]}`} className="calendar-control" onClick={() => nav.move(1)}><ChevronRight size={19} /></button>
      <button className="calendar-control jump-today" onClick={nav.today}>今天</button>
    </div>
    <CalendarRangeOptions />
    <div className="calendar-tools">
      {nav.view !== 'day' && <StandardWeek />}
      <FindTime />
    </div>
  </div>
}
