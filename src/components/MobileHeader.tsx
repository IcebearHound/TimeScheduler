import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import useUIStore from '../stores/uiStore'
import AccountMenu from './AccountMenu'
import { CalendarFilter, CalendarRangeOptions, DateJump, useCalendarNavigation, ViewSwitch } from './CalendarToolbar'

export default function MobileHeader() {
  const nav = useCalendarNavigation()
  return <header className="mobile-header">
    <div className="mobile-period">
      <button aria-label="上一页" className="mobile-icon-button" onClick={() => nav.move(-1)}><ChevronLeft size={20} /></button>
      <div className="mobile-date" data-calendar-period>{nav.title}</div>
      <button aria-label="下一页" className="mobile-icon-button" onClick={() => nav.move(1)}><ChevronRight size={20} /></button>
      <button aria-label="搜索" className="mobile-icon-button" onClick={() => useUIStore.getState().setIsSearchOpen(true)}><Search size={19} /></button>
      <AccountMenu mobile />
    </div>
    <div className="mobile-calendar-tools">
      <ViewSwitch mobile />
      <button aria-label="回到今天" className="calendar-control" onClick={nav.today}>今天</button>
      <DateJump />
      <CalendarFilter />
    </div>
    {nav.view !== 'day' && <CalendarRangeOptions />}
  </header>
}
