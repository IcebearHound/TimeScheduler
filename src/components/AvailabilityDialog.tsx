import './availability.css'
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Clock, Moon, Sun, Sunrise, X } from 'lucide-react'
import { addDays, formatDate, getStartOfDay, isSameDay } from '../utils/dateUtils'
import { availableWeek } from '../utils/availability'
import useEventStore from '../stores/eventStore'
import useUIStore from '../stores/uiStore'
import useNow from '../utils/useNow'
import { openNewEventAt } from '../app/commands'
import ModalShell from './ModalShell'

const dateLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' })
const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' })
const periods = [
  { label: '上午', from: 8, until: 12, Icon: Sunrise },
  { label: '下午', from: 12, until: 18, Icon: Sun },
  { label: '晚上', from: 18, until: 22, Icon: Moon },
]

export default function AvailabilityDialog({ onClose }: { onClose: () => void }) {
  const events = useEventStore(s => s.events)
  const now = useNow()
  const [minutes, setMinutes] = useState(60)
  const [anchor, setAnchor] = useState(() => getStartOfDay(useUIStore.getState().currentDate))
  const [selected, setSelected] = useState<number>()
  const [preference, setPreference] = useState<string>()
  const first = Math.max(+anchor, +getStartOfDay(now))
  const days = useMemo(() => availableWeek(events.values(), new Date(first), minutes, now), [events, first, minutes, now])
  const current = days.find(d => +d.day === selected) ?? days.find(d => d.slots.length) ?? days[0]
  const choices = periods.map(period => ({
    ...period, slots: current.slots.filter(({start}) => start.getHours() >= period.from && start.getHours() < period.until)
  }))
  const active = choices.find(p => p.label === preference && p.slots.length) ?? choices.find(p => p.slots.length)
  const page = (delta: number) => { setAnchor(addDays(days[0].day, delta)); setSelected(undefined) }
  return <ModalShell title="查找空闲时间" onClose={onClose} className="modal-backdrop z-50 animate-modal-backdrop">
    <div className="availability animate-modal-panel">
      <div className="availability-heading">
        <Clock size={20} /><h2>查找空闲时间</h2>
        <button className="header-icon" aria-label="关闭空闲时间" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="availability-options">
        <div className="duration-options" role="group" aria-label="需要多长时间">
          {[30, 60, 90, 120].map(n => <button key={n} aria-pressed={minutes === n} onClick={() => setMinutes(n)}>{n} 分钟</button>)}
        </div>
        <div className="availability-range">
          <strong>{days[0].day.getFullYear()}年{dateLabel.format(days[0].day)} – {dateLabel.format(days[6].day)}</strong>
          <button className="header-icon" aria-label="前七天" disabled={isSameDay(days[0].day, now)} onClick={() => page(-7)}><ChevronLeft size={18} /></button>
          <button className="header-icon" aria-label="后七天" onClick={() => page(7)}><ChevronRight size={18} /></button>
        </div>
        <div className="availability-days">
          {days.map(({ day, slots }) => <button key={+day} aria-pressed={current.day === day} aria-label={dateLabel.format(day) + (slots.length ? ' 有空闲' : ' 暂无空闲')} onClick={() => setSelected(+day)}>
            {isSameDay(day, now) ? '今天' : weekday.format(day)}<b>{day.getDate()}</b><i className={slots.length ? 'has-free-time' : ''} />
          </button>)}
        </div>
        <p>08:00–22:00 · 已避开所有日程，包括隐藏项</p>
        {active && <div className="availability-periods" role="group" aria-label="开始时段">
          {choices.map(({ label, Icon, slots }) => <button key={label} disabled={!slots.length}
            aria-pressed={label === active.label} onClick={() => setPreference(label)}><Icon size={16} />{label}</button>)}
        </div>}
      </div>
      <div className="availability-results" key={+current.day + '-' + minutes + active?.label}>
        {active && <section aria-label="可选开始时间">
          <h3>{dateLabel.format(current.day)} · 选择开始时间</h3>
          <div>{active.slots.map(({start, end}) => {
            const time = formatDate(start, 'HH:mm')
            const range = time + ' – ' + formatDate(end, 'HH:mm')
            return <button key={+start} title={range} aria-label={range} onClick={() => {
              onClose()
              openNewEventAt(start, minutes)
            }}>{time}</button>
          })}</div>
        </section>}
        {!current.slots.length && <div className="agenda-empty"><Clock size={24} /><h3>这一天没有连续 {minutes} 分钟的空档</h3>
          <button onClick={() => page(7)}>查看后七天</button></div>}
      </div>
    </div>
  </ModalShell>
}
