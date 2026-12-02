import { useState, useRef } from 'react'
import { Bell, ChevronDown } from 'lucide-react'
import type { Reminder } from '../../types/event'
import useDismissiblePanel from '../../utils/useDismissiblePanel'
import { reminderLabel } from '../../utils/reminderTime'
import ReminderQuickPicker from './ReminderQuickPicker'

export default function ReminderSelector({ reminders, onChange }: { reminders: Reminder[]; onChange: (items: Reminder[]) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismissiblePanel(ref, open, () => setOpen(false))
  const active = reminders.filter(r => r.enabled)
  return <div ref={ref} className="rounded-lg border border-slate-200 dark:border-slate-600">
    <button type="button" className="flex min-h-10 w-full items-center gap-2 px-3 text-left text-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Bell size={16} /><span>提醒</span><span className="ml-auto truncate text-xs text-slate-500">{active.length ? active.map(reminderLabel).join('、') : '未设置提醒'}</span><ChevronDown size={15} className={open ? 'rotate-180' : ''} />
    </button>
    {open && <div className="p-3 pt-0"><ReminderQuickPicker reminders={reminders} onChange={onChange} /></div>}
  </div>
}
