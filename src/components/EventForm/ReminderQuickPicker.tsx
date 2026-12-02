import { useState } from 'react'
import { Check, Pin, X } from 'lucide-react'
import type { Reminder, ReminderTime } from '../../types/event'
import { generateId } from '../../utils/idGenerator'
import { reminderLabel, reminderMinutes, reminderPresets } from '../../utils/reminderTime'

const defaultPins = ['1d', '2h', '30min']
const pinKey = 'calendar-reminder-pins'

export default function ReminderQuickPicker({ reminders, onChange, compact = false }: {
  reminders: Reminder[]; onChange: (items: Reminder[]) => void; compact?: boolean
}) {
  const [more, setMore] = useState(false)
  const [minutes, setMinutes] = useState(''), [label, setLabel] = useState('')
  const [pins, setPins] = useState<string[]>(() => {
    try { const stored: unknown = JSON.parse(localStorage.getItem(pinKey) || 'null'); if (Array.isArray(stored)) return stored.filter(v => typeof v === 'string') } catch {}
    return defaultPins
  })
  const pin = (value: string) => {
    const next = pins.includes(value) ? pins.filter(p => p !== value) : [...pins, value]
    setPins(next)
    try { localStorage.setItem(pinKey, JSON.stringify(next)) } catch {}
  }
  const matching = (value: ReminderTime) => reminders.find(r => reminderMinutes(r.time) === reminderMinutes(value))
  const add = (time: ReminderTime, customLabel?: string) => {
    const existing = matching(time)
    if (existing) onChange(reminders.map(r => r === existing ? { ...r, enabled: true, notified: false, ...(customLabel ? { label: customLabel } : {}) } : r))
    else onChange([...reminders, { id: generateId('reminder'), time, enabled: true, notified: false, ...(customLabel ? { label: customLabel } : {}) }])
  }
  const custom: ReminderTime = `${Number(minutes)}min`
  const valid = !!minutes && reminderMinutes(custom) !== null
  const addCustom = () => { if (valid) { add(custom, label.trim()); setMinutes(''); setLabel('') } }
  const presets = reminderPresets.filter(([value]) => more || pins.includes(value))
  return <div className={compact ? 'space-y-2 p-2 min-w-52' : 'space-y-3'}>
    {reminders.length > 0 && <div className="space-y-1">{reminders.map(r => <div key={r.id} className="flex min-h-8 items-center gap-1 rounded-lg bg-slate-50 px-2 text-sm dark:bg-slate-800">
      <label className="flex min-w-0 flex-1 items-center gap-2"><input type="checkbox" checked={r.enabled} onChange={() => onChange(reminders.map(item => item.id === r.id ? { ...item, enabled: !item.enabled } : item))} /><span className="truncate">{reminderLabel(r)}{r.label && ' · ' + reminderLabel({ time: r.time })}</span></label>
      <button type="button" className="grid h-8 w-8 place-items-center" aria-label={`移除提醒：${reminderLabel(r)}`} onClick={() => onChange(reminders.filter(item => item.id !== r.id))}><X size={14} /></button>
    </div>)}</div>}
    <div className="flex flex-wrap gap-1.5">{presets.map(([value, text]) => <div key={value} className="flex items-center rounded-lg border border-slate-200 dark:border-slate-600">
      <button type="button" className="inline-flex min-h-8 items-center gap-1 px-2 text-xs disabled:text-slate-500" disabled={matching(value)?.enabled} onClick={() => add(value)}>{matching(value)?.enabled && <Check size={12} />}{text}</button>
      {more && <button type="button" aria-pressed={pins.includes(value)} aria-label={`${pins.includes(value) ? '取消常用' : '设为常用'}：${text}`} className="min-h-8 px-2 text-slate-500" onClick={() => pin(value)}><Pin size={12} fill={pins.includes(value) ? 'currentColor' : 'none'} /></button>}
    </div>)}<button type="button" aria-expanded={more} className="min-h-8 px-2 text-xs font-semibold text-accent-700 dark:text-accent-200" onClick={() => setMore(!more)}>{more ? '收起' : '更多选项'}</button></div>
    {more && <div className="space-y-1.5">
      <label className="block text-xs text-slate-500">提前提醒（1–10080 分钟）</label>
      <div className="flex flex-wrap items-center gap-1.5" onKeyDown={e => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) { e.preventDefault(); addCustom() } }}>
        <input className="input-field w-20" aria-label="提前分钟数" type="number" min="1" max="10080" value={minutes} placeholder="分钟" onChange={e => setMinutes(e.target.value)} />
        <input className="input-field min-w-20 flex-1" aria-label="提醒标签" maxLength={100} placeholder="标签（可选）" value={label} onChange={e => setLabel(e.target.value)} />
        <button type="button" disabled={!valid} className="workspace-button disabled:opacity-50" onClick={addCustom}>添加</button>
      </div>
    </div>}
  </div>
}
