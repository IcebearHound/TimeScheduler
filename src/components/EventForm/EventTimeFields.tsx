import { ChevronDown, Clock, Layers } from 'lucide-react'
import { useId } from 'react'
import { toLocalDT, type useEventSchedule } from './useEventSchedule'
import './composer.css'
import { formatDate } from '../../utils/dateUtils'

const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'long' })
const presets = [[30, '30 分钟'], [60, '1 小时'], [90, '1.5 小时'], [120, '2 小时'], [180, '3 小时']] as const

export default function EventTimeFields({ schedule, expanded, toggle, onStart, onEnd }: {
  schedule: ReturnType<typeof useEventSchedule>; expanded: boolean; toggle: () => void
  onStart: (value: string) => void; onEnd: (value: string) => void
}) {
  const errorId = useId()
  const { start, end, duration, overlaps, alternative } = schedule
  const from = new Date(start), to = new Date(end)
  const valid = duration > 0
  const moveStart = (value: string) => {
    onStart(value)
    const t = +new Date(value)
    if (Number.isFinite(t)) onEnd(toLocalDT(new Date(t + (valid ? duration : 60) * 60000)))
  }
  const hours = Math.floor(duration / 60), minutes = duration % 60
  const durationText = valid ? [hours && `${hours} 小时`, minutes && `${minutes} 分钟`].filter(Boolean).join(' ') : ''
  const sameDay = start.slice(0, 10) === end.slice(0, 10)
  return <div className="composer-schedule">
    <button className="composer-time-toggle" type="button" aria-expanded={expanded} aria-label="编辑事件时间" onClick={toggle}>
      <span className="composer-date-tile" aria-hidden="true"><small>{start ? from.getMonth() + 1 + ' 月' : '日期'}</small><b>{start ? from.getDate() : '–'}</b></span>
      <span className="composer-time-copy"><strong>{start ? weekday.format(from) : '选择开始时间'}</strong><span>
        {start.slice(11) || '––:––'} – {end && !sameDay && to.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', ...(from.getFullYear() !== to.getFullYear() ? { year: 'numeric' } : {}) }) + ' '}{end.slice(11) || '––:––'}
      </span></span>
      {valid && <span className="composer-duration"><Clock size={13} />{durationText}</span>}
      <ChevronDown size={16} className={expanded ? 'rotate-180' : ''} />
    </button>
    {expanded && <div className="composer-time-fields">
      <label>开始时间<input type="datetime-local" required value={start} onChange={e => moveStart(e.target.value)} /></label>
      <label>结束时间<input type="datetime-local" required aria-invalid={!valid} aria-describedby={!valid ? errorId : undefined} value={end} onChange={e => onEnd(e.target.value)} /></label>
      <div role="group" aria-label="常用时长">{presets.map(([value, label]) => <button key={value} type="button" disabled={!start} aria-pressed={duration === value} onClick={() => onEnd(toLocalDT(new Date(+from + value * 60000)))}>{label}</button>)}</div>
    </div>}
    {!valid && <p className="composer-error" role="alert" id={errorId}>{start && end ? '结束时间必须晚于开始时间。' : '请补全开始和结束时间。'}</p>}
    {!!overlaps.length && <p className="composer-overlap"><Layers size={15} /><span>与「{overlaps[0].name}」{overlaps.length > 1 && `等 ${overlaps.length} 项日程`}时间重叠，可同时保留。
      {alternative && <button type="button" className="composer-suggest" onClick={() => { onStart(toLocalDT(alternative.start)); onEnd(toLocalDT(alternative.end)) }}>
        改到空档 · {formatDate(alternative.start, 'MM月DD日 HH:mm')} – {formatDate(alternative.end, 'HH:mm')}
      </button>}</span></p>}
  </div>
}
