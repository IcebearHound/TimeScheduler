import { useState } from 'react'
import { ChevronUp, ChevronDown, X } from 'lucide-react'
import type { Event, EventConflict } from '../types/event'
import useEventStore from '../stores/eventStore'
import ModalShell from './ModalShell'

const dateTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
function groupsFor(conflicts: EventConflict[]) {
  const events = new Map(conflicts.flatMap(c => c.events.map(e => [e.id, e] as const)))
  const groups: Event[][] = []
  let end = -Infinity
  for (const event of [...events.values()].sort((a, b) => +a.startTime - +b.startTime)) {
    if (event.startTime.getTime() >= end) { groups.push([]); end = -Infinity }
    groups[groups.length - 1].push(event); end = Math.max(end, +event.endTime)
  }
  return groups.map(group => group.sort((a, b) => b.priority - a.priority || +a.startTime - +b.startTime || a.id.localeCompare(b.id)))
}

export default function ConflictDialog({ conflicts, onClose, onResolve }: {
  conflicts: EventConflict[]; onClose: () => void; onResolve: () => void
}) {
  const [groups, setGroups] = useState(() => groupsFor(conflicts))
  const [changed, setChanged] = useState(false)
  const move = (index: number, row: number, by: number) => {
    setGroups(current => current.map((group, i) => {
      if (i !== index) return group
      const next = group.slice(); [next[row], next[row + by]] = [next[row + by], next[row]]
      return next
    })); setChanged(true)
  }
  return <ModalShell title="调整重叠日程优先级" onClose={onClose} className="modal-backdrop z-50">
    <div className="animate-modal-panel max-h-[80dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-modal dark:bg-slate-900">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">调整重叠日程优先级</h2><button type="button" className="btn-icon" aria-label="关闭优先级设置" onClick={onClose}><X size={18} /></button></div>
      <p className="my-3 text-sm text-slate-500">时间不变。日历空间不足时，排在前面的日程优先显示。</p>
      {groups.map((group, index) => <ol key={index} className="mb-3 divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
        {group.map((event, i) => <li key={event.id} className="flex items-center gap-2 p-2">
          <span className="w-6 text-center text-sm tabular-nums text-slate-500">{i + 1}</span><div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{event.name}</div><div className="text-xs text-slate-500">{dateTime.format(event.startTime)} – {dateTime.format(event.endTime)}</div>
          </div>
          {([-1, 1] as const).map(by => <button key={by} aria-label={`${by < 0 ? '上移' : '下移'}：${event.name}`} className="btn-icon disabled:opacity-30" disabled={!group[i + by]} onClick={() => move(index, i, by)}>{by < 0 ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>)}
        </li>)}
      </ol>)}
      <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={onClose}>取消</button><button className="btn-primary" onClick={() => {
        if (changed) useEventStore.getState().orderEventPriorities(groups.flat().map(e => e.id))
        onResolve()
      }}>确认优先级</button></div>
    </div>
  </ModalShell>
}
