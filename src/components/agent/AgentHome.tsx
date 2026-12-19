import { memo, useMemo } from 'react'
import { AlarmClock, ArrowUpRight, CalendarPlus, ChevronRight, Clock3, GraduationCap, Layers } from 'lucide-react'
import { addDays, getStartOfDay, isSameDay } from '../../utils/dateUtils'
import { clock, conflictingEvents, dayLabel, localTools, pendingTasks, quickExample } from '../../utils/agentLocal'
import { nextAvailable } from '../../utils/availability'
import type { Event } from '../../types/event'
import useEventStore from '../../stores/eventStore'
import useNow from '../../utils/useNow'

// A tiny tear-off calendar that always shows the actual date, even offline.
function CalendarMark({ day }: { day: number }) {
  return <svg className="agent-calendar-mark" viewBox="0 0 118 96" aria-hidden="true">
    <path d="M11 52C8 20 72-5 99 22c24 23 8 58-29 65-26 6-56-7-59-35Z" fill="var(--workspace-accent)" opacity=".09" />
    <g transform="rotate(-9 57 47)">
      <path d="M28 26Q28 17 38 17H82Q90 17 90 26V70Q90 79 82 79H38Q28 79 28 70Z" fill="#1b4fc0" />
      <rect x="25" y="13" width="62" height="61" rx="9" fill="#3876ed" stroke="#225bc9" strokeWidth="1.3" />
      <path d="M25 31H87V65Q87 74 78 74H34Q25 74 25 65Z" fill="#f9fcff" />
      <path d="M26 31H86" stroke="#cddfff" strokeWidth="2" />
      {[39, 73].map(x => <g key={x}>
        <circle cx={x} cy="21" r="4" fill="#1648b1" />
        <path d={`M${x} 10V21`} stroke="#e0edff" strokeWidth="4.5" strokeLinecap="round" />
      </g>)}
      <text fill="#225bc9" x="55" y="63" textAnchor="middle" fontSize="29" fontWeight="750">{day}</text>
    </g>
    <circle cx="85" cy="65" r="19" fill="#194bb7" />
    <circle cx="84" cy="63" r="18" fill="#c3e9fa" stroke="#3684de" strokeWidth="1.8" />
    <circle cx="84" cy="63" r="14" fill="#f4fcff" />
    <path d="M84 53V63L91 67" stroke="#225bbf" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" fill="none" />
    <circle cx="84" cy="63" r="2.4" fill="#0a4ebd" />
    <path d="M103 14C104 21 106 23 113 24C106 25 104 27 103 34C102 27 100 25 93 24C100 23 102 21 103 14Z" fill="#f4ad36" />
    <path d="M14 54C15 60 16 61 22 62C16 63 15 64 14 70C13 64 12 63 6 62C12 61 13 60 14 54Z" fill="#3c91e9" />
    <circle cx="12" cy="28" r="2.7" fill="#55c7c1" />
  </svg>
}

function Today({ ask, now, events }: { ask: (text: string) => void; now: Date; events: Event[] }) {
  const from = +getStartOfDay(now)
  const until = +addDays(new Date(from), 1)
  const today = useMemo(() => events
    .filter(e => +e.startTime < until && +e.endTime > from)
    .sort((a, b) => +a.startTime - +b.startTime), [events, from, until])
  const next = today.find(e => e.endTime > now)
  const position = (d: Date) => 100 * Math.max(0, Math.min(1, (+d - from) / (until - from)))
  return <div className="agent-brief">
    <div className="agent-greeting">
      <div><p>{dayLabel(now)}</p><h3>今天怎么安排？</h3></div>
      <CalendarMark day={now.getDate()} />
    </div>
    <button className="agent-day" onClick={() => ask(localTools.today)} title="查看今日日程">
      <span className="agent-day-title">
        {today.length ? `今天有 ${today.length} 项日程` : '今天还没有日程'}
        <span>查看<ChevronRight size={14} /></span>
      </span>
      <span className="agent-track" aria-hidden="true">
        {today.map(e => <i key={e.id} className={e.endTime <= now ? 'is-past' : undefined}
          style={{ left: position(e.startTime) + '%', width: position(e.endTime) - position(e.startTime) + '%' }} />)}
        <b style={{ left: position(now) + '%' }} />
      </span>
      <span className="agent-ticks" aria-hidden="true">{['00', '06', '12', '18', '24'].map(h => <span key={h}>{h}</span>)}</span>
      {next && <span className="agent-up-next"><Clock3 size={14} />
        {next.startTime <= now
          ? '进行中' + (isSameDay(next.endTime, now) ? ' · ' + clock(next.endTime) + ' 结束' : '')
          : clock(next.startTime) + (isSameDay(next.endTime, now) ? '–' + clock(next.endTime) : ' 开始')}
        <strong className="truncate">{next.name}</strong>
      </span>}
    </button>
  </div>
}

interface Props {
  ask: (text: string) => void
  plan: () => void
  prepare: (id: string) => void
  insert: (text: string) => void
  local: boolean
}
function useBrief() {
  const now = useNow()
  const items = useEventStore(s => s.events)
  const types = useEventStore(s => s.eventTypes)
  const chains = useEventStore(s => s.eventChains)
  const events = useMemo(() => [...items.values()], [items])
  // Task completion and skip rules only change with calendar data. Reuse the
  // eligibility list across clock ticks; the overdue boundary still moves.
  const pending = useMemo(() => pendingTasks(events, [...types.values()], [...chains.values()], new Date()), [events, types, chains])
  return useMemo(() => {
    const until = addDays(getStartOfDay(now), 7)
    const upcoming = events.filter(e => e.startTime < until && e.endTime > now)
    const slot = nextAvailable(upcoming, now, 60, now)
    const day = slot && (isSameDay(slot.start, now) ? '今天' : isSameDay(slot.start, addDays(now, 1)) ? '明天' : dayLabel(slot.start))
    const free = slot ? `${day} ${clock(slot.start)}–${clock(slot.end)} 有空` : '未来 7 天没有整小时空档'
    const conflicts = conflictingEvents(upcoming).size
    let late = 0, due = 0, exam: Event | undefined
    for (const task of pending) {
      if (task.due >= +until) continue
      if (task.kind === '考试') {
        if (task.due > +now && (!exam || task.due < +exam.startTime)) exam = task.event
      } else if (task.due < +now) late++
      else due++
    }
    return { events, now, free, conflicts, late, due, exam }
  }, [events, now, pending])
}

function AgentHome({ ask, plan, prepare, insert, local }: Props) {
  const { events, now, free, conflicts, late, due, exam } = useBrief()
  const tools = [
    { label: '找空档排自习', description: free, icon: Clock3, action: plan },
    { label: '查看近期截止', icon: AlarmClock, action: () => ask(localTools.deadlines),
      description: (late ? `${late} 项已逾期 · ` : '') + (due ? `7 天内有 ${due} 项待交` : '7 天内暂无待交任务'),
      badge: late ? `${late} 项逾期` : due ? `${due} 项待交` : '' },
    { label: '检查日程冲突', icon: Layers, action: () => ask(localTools.conflicts),
      description: conflicts ? `未来 7 天有 ${conflicts} 项日程重叠` : '未来 7 天没有时间冲突',
      badge: conflicts ? `${conflicts} 项重叠` : '' },
  ]
  return <div className="agent-home">
    <Today ask={ask} events={events} now={now} />
    <section className="agent-tools" aria-label="本地日程工具">
      <h3>快捷操作{!local && <span>在本机处理</span>}</h3>
      {tools.map(({ label, description, icon: Icon, action, badge }) => <button key={label} className="agent-tool" onClick={() => action()}>
        <span className="agent-tool-symbol"><Icon size={19} /></span>
        <span><b>{label}</b><small>{description}</small></span>
        {badge && <span className="agent-tool-count">{badge}</span>}
        <ChevronRight size={16} />
      </button>)}
    </section>
    {exam ? <button className="agent-example agent-upcoming" title={exam.name + ' · 安排考前复习'} onClick={() => prepare(exam.id)}>
      <GraduationCap size={17} />
      <span className="truncate">{exam.startTime.getMonth() + 1}月{exam.startTime.getDate()}日 {clock(exam.startTime)} · {exam.name}</span>
      <b>安排复习</b><ChevronRight size={14} />
    </button> : <button className="agent-example" title="将示例填入输入框" onClick={() => insert(local ? quickExample : '帮我把明天的空档分成两段，每段安排 45 分钟复习。')}>
      <CalendarPlus size={16} /><span>试试：{local ? '明天 14:00 自习 @图书馆' : '用明天的空档安排两次复习'}</span><ArrowUpRight size={15} />
    </button>}
  </div>
}
export default memo(AgentHome)
