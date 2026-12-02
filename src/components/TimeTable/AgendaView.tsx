import { useLayoutEffect, useMemo, useRef } from 'react'
import { CalendarCheck2, ChevronRight, MapPin } from 'lucide-react'
import useCalendarEvents from './useCalendarEvents'
import useUIStore from '../../stores/uiStore'
import useEventStore from '../../stores/eventStore'
import { calendarDays, eventsByDay } from '../../utils/calendarView'
import { isJumping } from '../../utils/scrollTarget'
import useNow from '../../utils/useNow'
import { openNewEvent } from '../../app/commands'

const weekDay = new Intl.DateTimeFormat('zh-CN', { weekday: 'long' })
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export default function AgendaView() {
  const date = useUIStore(s => s.currentDate)
  const count = useUIStore(s => s.calendarDayCount)
  const selected = useUIStore(s => s.selectedEventId)
  const hidden = useUIStore(s => !!(s.filterTypeIds.size || s.hiddenGroupIds.size))
  const hasEvents = useEventStore(s => s.events.size > 0)
  const types = useEventStore(s => s.eventTypes)
  const chains = useEventStore(s => s.eventChains)
  const events = useCalendarEvents(date, 'agenda', count)
  const sections = useMemo(() => eventsByDay(calendarDays(date, count), events).filter(section => section.events.length), [date, count, events])
  const today = useNow().toDateString()
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (!isJumping()) root.current?.scrollTo({ top: 0 }) }, [date, count])
  return <div ref={root} data-calendar-scroll className="agenda-scroll" role="region" aria-label="日程列表" tabIndex={0}>
    {!sections.length && <div className="agenda-empty"><CalendarCheck2 size={28} strokeWidth={1.5} /><h3>{hidden ? '这段时间没有符合筛选的日程' : '这段时间还没有日程'}</h3>
      {hidden ? <button onClick={() => { const ui = useUIStore.getState(); ui.clearTypeFilters(); ui.clearHiddenGroups() }}>显示全部类型与分组</button> : hasEvents && <button onClick={openNewEvent}>添加一项日程</button>}
    </div>}
    {sections.map(({ day, end, events: items }) => <section key={+day} className="agenda-day">
      <h3><span className={day.toDateString() === today ? 'is-today' : ''}>{day.getDate().toString().padStart(2, '0')}</span>
        <span>{weekDay.format(day)}<small>{day.getMonth() + 1} 月{day.toDateString() === today ? ' · 今天' : ''}</small></span>
      </h3>
      <ul>{items.map(event => {
        const type = types.get(event.typeId), chain = chains.get(event.chainId)
        const location = event.properties.location || event.properties['地点']
        return <li key={event.id}><button className="agenda-row" aria-pressed={selected === event.id}
          id={event.startTime >= day || day.toDateString() === date.toDateString() ? `event-${event.id}` : undefined}
          onClick={() => { const ui = useUIStore.getState(); ui.setSelectedEvent(event.id); ui.setIsEventPanelOpen(true) }}>
          <span className="agenda-times">{event.startTime < day ? '接上日' : clock.format(event.startTime)}<small>{event.endTime > end ? '至次日' : +event.endTime === +end ? '24:00' : clock.format(event.endTime)}</small></span>
          <span className="agenda-rail" style={{ backgroundColor: event.color || chain?.color || type?.color || 'var(--workspace-accent)' }} />
          <span className="agenda-item-copy"><strong>{event.name}</strong><small>{[type?.name, chain?.name].filter(Boolean).join(' · ')}{location && <span><MapPin size={12} />{location}</span>}</small></span>
          <ChevronRight size={16} aria-hidden="true" />
        </button></li>
      })}</ul>
    </section>)}
  </div>
}
