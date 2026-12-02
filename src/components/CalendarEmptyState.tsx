import { Plus, Upload, X } from 'lucide-react'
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
    <div className="empty-art" aria-hidden="true"><div className="mini-planner"><b /><b /><b /></div></div>
    <div className="empty-copy"><h2>把第一件事放进日历</h2><p className="empty-description">记下下一堂课，或导入整学期的课表。</p>
    <div className="empty-actions">
      <button className="empty-primary" onClick={openNewEvent}><Plus size={16} aria-hidden="true" />创建日程</button>
      <button className="empty-secondary" onClick={() => useUIStore.getState().setIsImportDialogOpen(true)}><Upload size={16} aria-hidden="true" />导入课表</button>
      <RestoreBackupButton className="empty-secondary" fileLabel="从日历选择备份" />
    </div>
    </div>
    <button className="empty-dismiss" title="收起开始规划" aria-label="收起开始规划" onClick={() => setDismissed(true)}><X size={17} /></button>
  </section>
}
