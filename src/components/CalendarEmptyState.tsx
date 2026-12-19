import { CalendarPlus, Plus, Upload, X } from 'lucide-react'
import { useState } from 'react'
import useUIStore from '../stores/uiStore'
import useEventStore from '../stores/eventStore'
import { openNewEvent } from '../app/commands'
import RestoreBackupButton from './RestoreBackupButton'

export default function CalendarEmptyState() {
  const count = useEventStore(s => s.events.size)
  const [dismissed, setDismissed] = useState(false)
  if (count || dismissed) return null
  return <section className="calendar-empty" aria-label="开始规划">
    <span className="empty-icon"><CalendarPlus size={24} aria-hidden="true" /></span>
    <div className="empty-copy">
      <h2>安排第一项日程</h2>
      <p>记下一件事，或一次导入整学期的课表。</p>
    </div>
    <div className="empty-actions">
      <button className="empty-primary" onClick={openNewEvent}><Plus size={16} aria-hidden="true" />创建日程</button>
      <button className="empty-secondary empty-import" onClick={() => useUIStore.getState().setIsImportDialogOpen(true)}><Upload size={16} aria-hidden="true" />导入课表</button>
      <RestoreBackupButton className="empty-secondary" fileLabel="从日历选择备份" />
    </div>
    <button className="empty-dismiss" title="收起开始规划" aria-label="收起开始规划" onClick={() => setDismissed(true)}><X size={17} /></button>
  </section>
}
