import ModalShell from './ModalShell'
import { CalendarDays, X } from 'lucide-react'
import useUIStore from '../stores/uiStore'
import EventForm from './EventForm/EventForm'

export default function EventModal() {
  const eventId = useUIStore(s => s.selectedEventId)
  const time = useUIStore(s => s.newEventTime)
  const title = eventId ? '编辑事件' : '新建事件'
  const close = () => {
    const ui = useUIStore.getState()
    ui.setIsEventPanelOpen(false)
    ui.setSelectedEvent(undefined)
  }
  return <ModalShell title={title} closeLabel="关闭事件编辑" onClose={close} className="modal-backdrop z-50 animate-modal-backdrop">
    <div className="event-composer animate-modal-panel" onClick={e => e.stopPropagation()}>
      <div className="composer-heading">
        <span className="composer-symbol"><CalendarDays size={21} /></span>
        <h2>{title}</h2><button type="button" aria-label="关闭事件编辑" onClick={close}><X size={19} /></button>
      </div>
      <EventForm key={eventId || 'new'} eventId={eventId} defaultStart={time?.start} defaultEnd={time?.end} onClose={close} />
    </div>
  </ModalShell>
}
