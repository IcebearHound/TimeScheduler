import { useMemo, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react'
import { addDays, formatDate, getStartOfDay, isSameDay } from '../../utils/dateUtils'
import { clock, dayLabel, inPeriod, periods, preparationLabel, type Period, type Plan } from '../../utils/agentLocal'
import { availableWeek, type Slot } from '../../utils/availability'
import useNow from '../../utils/useNow'
import useEventStore from '../../stores/eventStore'

const presets = [30, 45, 60, 90, 120]

interface Props {
  plan: Plan
  busy: boolean
  onPreview: (title: string, slots: Slot[]) => void
}

export default function AgentPlanner({ plan, busy, onPreview }: Props) {
  const events = useEventStore(s => s.events)
  const now = useNow()
  const [title, setTitle] = useState(plan.title)
  const [start, setStart] = useState(() => getStartOfDay(plan.date))
  const [minutes, setMinutes] = useState(plan.minutes)
  const [custom, setCustom] = useState(!presets.includes(plan.minutes))
  const [period, setPeriod] = useState<Period>(plan.period)
  const [chosen, setChosen] = useState<Record<number, number>>({})
  const { moving, preparation } = plan
  const until = preparation?.until
  const valid = Number.isInteger(minutes) && minutes > 0 && minutes <= 840
  const first = Math.max(+getStartOfDay(now), +start)
  const days = useMemo(() => availableWeek(events.values(), new Date(first), valid ? minutes : 0, now, moving?.id)
    .filter(({ day }, i) => !until || i === 0 || day < until)
    .map(({ day, slots }) => ({ day, slots: slots.filter(slot => inPeriod(slot.start, period) &&
      (!moving || Date.parse(moving.startTime) !== +slot.start) && (!until || slot.end <= until)) })),
    [events, first, minutes, valid, now, period, moving, until])
  const selected = days.flatMap(({ day, slots }) => slots.filter(s => +s.start === chosen[+day]))
  const choose = (day: Date, slot?: number) => setChosen({ ...(plan.moving ? {} : chosen), [+day]: slot ?? 0 })
  const changeWeek = (delta: number) => { setStart(addDays(days[0].day, delta)); setChosen({}) }
  const lastDate = until && formatDate(new Date(+until - 1))
  const finalWeek = until && addDays(days[0].day, 7) >= until
  const suggested = days.filter(d => d.slots.length).slice(0, 3)
  return <form className="agent-plan" onSubmit={e => {
    e.preventDefault()
    if (title.trim() && selected.length && !busy) onPreview(title.trim(), selected)
  }}>
    <div className="agent-scroll">
      <div className="agent-page-body">
        <h3>{moving ? '选择新的时间' : preparation ? (preparation.exam ? '安排考前复习' : '安排准备时间') : '找空档排自习'}</h3>
        <p className="agent-muted">每天 08:00–22:00，避开所有日程，包括隐藏项。</p>
        {preparation && <p className="agent-moving"><strong>{preparation.task.name}</strong><br />{preparationLabel(preparation)} · 原日程不变</p>}
        {plan.moving ? <p className="agent-moving">{title} · {minutes} 分钟</p> :
          <label className="agent-field">日程名称
            <input className="workspace-input" maxLength={500} value={title} onChange={e => setTitle(e.target.value)} placeholder="例如：复习高数" />
          </label>}
        {!plan.moving && <fieldset>
          <legend>每次时长（分钟）</legend>
          <div className="agent-segments">{presets.map(n => <button type="button" key={n} aria-pressed={!custom && minutes === n} onClick={() => {
            setCustom(false)
            if (minutes !== n) { setMinutes(n); setChosen({}) }
          }}>{n}</button>)}
            <button type="button" aria-pressed={custom} onClick={() => setCustom(true)}>自定</button>
          </div>
          {custom && <label className="agent-duration">自定时长
            <input type="number" className="workspace-input" inputMode="numeric" aria-label="自定时长（分钟）" value={minutes || ''}
              onChange={e => { setChosen({}); setMinutes(Number(e.target.value)) }} step="1" min="1" max="840" required />
            分钟
          </label>}
          {!valid && <p className="agent-negative" role="alert">请输入 1–840 之间的整数。</p>}
        </fieldset>}
        <fieldset><legend>开始时段</legend><div className="agent-segments">{periods.map(p =>
          <button type="button" key={p} aria-pressed={period === p} onClick={() => {
            if (p !== period) { setPeriod(p); setChosen({}) }
          }}>{p}</button>)}</div></fieldset>
        <div className="agent-week">
          <CalendarDays size={16} />
          <input aria-label="空档起始日期" type="date" value={formatDate(days[0].day)} min={formatDate(now)} max={lastDate} onChange={e => {
            if (e.target.value && (!lastDate || e.target.value <= lastDate)) { setStart(new Date(e.target.value + 'T00:00:00')); setChosen({}) }
          }} />
          <button type="button" className="agent-icon-button" aria-label="查看前七天" disabled={isSameDay(days[0].day, now)} onClick={() => changeWeek(-7)}><ChevronLeft size={17} /></button>
          <button type="button" className="agent-icon-button" aria-label="查看后七天" disabled={finalWeek} onClick={() => changeWeek(7)}><ChevronRight size={17} /></button>
        </div>
        <div className="agent-plan-explainer">
          {plan.moving ? '选择一个空档' : '选择日期，可多选'}
          {!plan.moving && suggested.length > 1 && <button type="button" className="agent-link" onClick={() => setChosen(Object.fromEntries(suggested.map(d => [+d.day, +d.slots[0].start])))}>
            选前 {suggested.length} 天
          </button>}
        </div>
        {days.map(({ day, slots }) => {
          const value = selected.find(s => isSameDay(s.start, day))
          const label = dayLabel(day)
          return <div className="agent-slot" key={+day} data-selected={!!value}>
            <label>
              <input type={plan.moving ? 'radio' : 'checkbox'} name="days" aria-label={label} disabled={!slots.length} checked={!!value}
                onChange={e => choose(day, e.target.checked ? +slots[0].start : undefined)} />
              <span>{label}</span>
            </label>
            {slots.length ? <select aria-label={label + '的空档'} value={value ? +value.start : +slots[0].start}
              onChange={e => choose(day, Number(e.target.value))}>
              {slots.map(s => <option key={+s.start} value={+s.start}>{clock(s.start)}–{clock(s.end)}</option>)}
            </select> : <span className="agent-muted">没有空档</span>}
          </div>
        })}
        {valid && !suggested.length && <p className="agent-muted">{finalWeek ? '剩余时间没有合适的空档。试试缩短时长或调整时段。' : '这 7 天没有合适的空档。试试其他时段或下一周。'}</p>}
      </div>
    </div>
    <div className="agent-plan-footer">
      <span>已选 {selected.length} 天 · {selected.length * minutes} 分钟</span>
      <button className="agent-primary" disabled={!selected.length || !title.trim() || busy}>预览安排<ArrowRight size={15} /></button>
    </div>
  </form>
}
