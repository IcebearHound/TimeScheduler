import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowUpRight, CalendarDays, Check, ChevronRight, Cloud, HardDrive, WifiOff } from 'lucide-react'
import useEventStore from '../stores/eventStore'
import useUIStore from '../stores/uiStore'
import usePersistenceStore from '../stores/persistenceStore'
import useCloudSyncStore from '../stores/cloudSyncStore'
import useAccountDialogStore from '../stores/accountDialogStore'
import useNow from '../utils/useNow'
import { getStartOfDay, addDays } from '../utils/dateUtils'
import { navigateToEvent } from '../utils/navigation'

function SaveStatus() {
  const issues = usePersistenceStore(s => s.issues)
  const status = useCloudSyncStore(s => s.status)
  const provider = useCloudSyncStore(s => s.provider)
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update); window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  const hasIssue = Object.keys(issues).length > 0
  const cloudIssue = status === 'error' || status === 'conflict'
  const syncing = status === 'syncing' || status === 'connecting'
  const label = hasIssue ? '保存需要处理' : cloudIssue ? '云同步需要处理' : !online ? '离线 · 保存在此设备' : status === 'synced' ? '已同步到云端' : syncing ? '正在同步…' : '保存在此设备'
  const Icon = hasIssue ? HardDrive : cloudIssue ? AlertTriangle : !online ? WifiOff : syncing || status === 'synced' ? Cloud : Check
  return <button className={`save-status ${hasIssue || cloudIssue ? 'needs-attention' : ''}`} aria-label={`保存状态：${label}`} title={label} onClick={() => {
    if (hasIssue || (!cloudIssue && !provider)) useUIStore.getState().setIsSettingsOpen(true)
    else useAccountDialogStore.getState().open(provider)
  }}>
    <Icon size={15} aria-hidden="true" /><span>{label}</span><ChevronRight size={12} aria-hidden="true" />
  </button>
}

export default function WorkspaceOverview() {
  const events = useEventStore(s => s.events)
  const now = useNow()
  const summary = useMemo(() => {
    const start = getStartOfDay(now), end = addDays(start, 1)
    let today = 0
    let upcoming
    for (const event of events.values()) {
      if (event.startTime < end && event.endTime > start) today++
      if (event.endTime > now && (!upcoming || event.startTime < upcoming.startTime)) upcoming = event
    }
    return { today, upcoming }
  }, [events, now])
  return <section className="workspace-overview" aria-label="日程概览">
    <div className="overview-main">
      <div className="workspace-eyebrow"><CalendarDays size={14} aria-hidden="true" />我的日程<span>/</span>{now.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}</div>
      <div className="overview-heading">
        <h1>日程工作台</h1>
        <button className="overview-today" title="查看今天的日程" onClick={() => {
          const ui = useUIStore.getState()
          ui.setCurrentDate(new Date())
          ui.setViewMode('day')
        }}>今天 <strong>{summary.today}</strong> 个日程</button>
      </div>
      {summary.upcoming && <button className="overview-next" onClick={() => navigateToEvent(summary.upcoming!.id)}>
        <span>{summary.upcoming.startTime <= now ? '进行中' : '接下来'}</span>
        <time dateTime={summary.upcoming.startTime.toISOString()}>{summary.upcoming.startTime.toDateString() === now.toDateString() ? summary.upcoming.startTime.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : summary.upcoming.startTime.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
        <span className="truncate">{summary.upcoming.name}</span><ArrowUpRight size={14} className="shrink-0" aria-hidden="true" />
      </button>}
    </div>
    <SaveStatus />
  </section>
}
