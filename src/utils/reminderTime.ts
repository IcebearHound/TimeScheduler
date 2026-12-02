import type { Reminder, ReminderTime } from '../types/event'

export const reminderPresets = [
  ['1w', '1 周前', 10080], ['3d', '3 天前', 4320], ['1d', '1 天前', 1440], ['6h', '6 小时前', 360],
  ['2h', '2 小时前', 120], ['30min', '30 分钟前', 30], ['10min', '10 分钟前', 10],
  ['5min', '5 分钟前', 5], ['2min', '2 分钟前', 2], ['at-time', '准时', 0],
] as const

export function reminderMinutes(time: string): number | null {
  const preset = reminderPresets.find(([value]) => value === time)
  if (preset) return preset[2]
  if (!/^[1-9]\d{0,4}min$/.test(time)) return null
  const minutes = Number(time.slice(0, -3))
  return minutes <= 10080 ? minutes : null
}

export function validReminderTime(value: string): value is ReminderTime {
  return reminderMinutes(value) !== null
}

export function reminderLabel(r: Pick<Reminder, 'label' | 'time'>) {
  return r.label || reminderPresets.find(([value]) => value === r.time)?.[1] || `${reminderMinutes(r.time)} 分钟前`
}
