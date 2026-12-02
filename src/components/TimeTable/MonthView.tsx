/**
 * 月视图 - 含事件链高亮
 */
import React, { useMemo, useState } from 'react'
import useUIStore from '../../stores/uiStore'
import useEventStore from '../../stores/eventStore'
import { addDays, formatDate, getMonthDays } from '../../utils/dateUtils'
import EventBlockItem from './EventBlockItem'
import useLayoutStore from '../../stores/layoutStore'
import useCalendarEvents from './useCalendarEvents'
import useNow from '../../utils/useNow'

export default function MonthView() {
  const isMobile = useLayoutStore(s => s.isMobile)
  const currentDate = useUIStore((s) => s.currentDate)
  const setCurrentDate = useUIStore((s) => s.setCurrentDate)
  const setViewMode = useUIStore((s) => s.setViewMode)
  const selectedEventId = useUIStore(s => s.selectedEventId)
  const selectedChainId = useEventStore(s => selectedEventId ? s.events.get(selectedEventId)?.chainId : undefined)
  const chains = useEventStore(s => s.eventChains)
  const [dateCursor, setDateCursor] = useState<{ anchor: Date; index: number }>()
  const today = useNow().toDateString()

  const monthDays = useMemo(() => getMonthDays(currentDate), [currentDate])
  const tabStop = dateCursor?.anchor === currentDate ? dateCursor.index : monthDays.findIndex(day => day.toDateString() === currentDate.toDateString())
  const dayNames = ['一', '二', '三', '四', '五', '六', '日']
  const visibleEvents = useCalendarEvents(currentDate, 'month')
  const monthEvents = useMemo(() => [...visibleEvents].sort((a, b) => +a.startTime - +b.startTime), [visibleEvents])

  const chainMonthIds = useMemo(() => {
    if (!selectedChainId) return new Set<string>()
    return new Set(monthEvents.filter(e => e.chainId === selectedChainId && e.id !== selectedEventId).map(e => e.id))
  }, [selectedChainId, monthEvents, selectedEventId])

  const openDay = (day: Date) => {
    setCurrentDate(day)
    setViewMode('day')
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-1 overflow-auto">
        <div className="month-grid-lines grid grid-cols-7 gap-px sticky top-0 z-[15]">
          {dayNames.map(d => <div key={d} className="month-weekday">{d}</div>)}
        </div>
        <div data-month-grid aria-label="月历" className="month-grid-lines grid grid-cols-7 gap-px">
          {monthDays.map((day, i) => {
            const dayEnd = addDays(day, 1)
            const de = monthEvents.filter(e => e.startTime < dayEnd && e.endTime > day)
            const isCM = day.getMonth() === currentDate.getMonth()
            const isT = day.toDateString() === today
            return (
              <div key={formatDate(day)} data-month-date={formatDate(day)} onClick={() => { if (isMobile) openDay(day); else setCurrentDate(day) }} onDoubleClick={() => { setCurrentDate(day); setViewMode('week') }}
                className={`month-cell ${isCM ? '' : 'outside-month'} ${isT ? 'is-today' : ''} ${currentDate.toDateString() === day.toDateString() ? 'ring-2 ring-accent-400 ring-inset' : ''}`}>
                <div className={`text-sm font-bold mb-1 flex items-center gap-1 ${isCM ? 'text-slate-900 dark:text-white' : 'text-slate-400 dark:text-slate-600'}`}>
                  <button aria-label={`${day.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}，${de.length} 个日程`} aria-current={isT ? 'date' : undefined} className={`month-day-button ${isT ? 'is-today' : ''}`}
                    tabIndex={i === tabStop ? 0 : -1}
                    onFocus={() => setDateCursor({ anchor: currentDate, index: i })}
                    onClick={e => { e.stopPropagation(); openDay(day) }} onKeyDown={e => {
                    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
                    if (offset !== undefined) {
                      e.preventDefault()
                      const target = e.currentTarget.closest('[data-month-grid]')?.querySelectorAll<HTMLButtonElement>('.month-day-button')[(i + offset + monthDays.length) % monthDays.length]
                      target?.focus()
                    }
                  }}>{day.getDate()}</button>
                </div>
                <div className="space-y-0.5">
                  {isMobile ? (
                    <>
                      <div className="flex flex-wrap gap-1">
                        {de.slice(0, 4).map(event => <span key={event.id} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: event.color || chains.get(event.chainId)?.color || '#3B82F6' }} />)}
                      </div>
                      {de.length > 0 && <div className="truncate text-[9px] font-medium text-slate-500 dark:text-slate-400">{de[0].name}{de.length > 1 ? ` +${de.length - 1}` : ''}</div>}
                    </>
                  ) : (
                    <>
                      {de.slice(0, 4).map(e => <EventBlockItem key={e.id} event={e} compact isHighlighted={chainMonthIds.has(e.id)} />)}
                      {de.length > 4 && <button type="button" className="month-more" aria-label={`查看 ${day.getMonth() + 1} 月 ${day.getDate()} 日的全部 ${de.length} 个日程`}
                        onClick={e => { e.stopPropagation(); openDay(day) }} onDoubleClick={e => e.stopPropagation()}>+{de.length - 4} 更多</button>}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
