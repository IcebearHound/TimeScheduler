import { addDays, getStartOfDay, getStartOfWeek } from './dateUtils'

const time = /^(上午|下午|晚上)?\s*(\d{1,2})(?:[:：](\d{2})|点(半|\d{1,2}分?)?)(?!\d)/

export function readClock(text: string, period?: string) {
  const token = time.exec(text)
  if (!token) return
  let hours = Number(token[2])
  const minutes = token[4] === '半' ? 30 : Number(token[3] || token[4]?.replace('分', '') || 0)
  if (hours > 23 || minutes > 59) return
  const prefix = token[1] || period
  if ((prefix === '下午' || prefix === '晚上') && hours < 12) hours += 12
  return { hours, minutes, prefix, rest: text.slice(token[0].length).trim() }
}

/** Offer, never silently apply, a structured draft for a leading time expression. */
export function quickEntry(input: string, selected: Date, now: Date, duration: number) {
  const text = input.trim()
  const date = /^(今天|明天|后天|(?:本|下)?周[一二三四五六日天])/.exec(text)?.[1] || ''
  let day = getStartOfDay(selected)
  if (date.includes('周')) {
    const offset = '一二三四五六日'.indexOf(date.slice(-1).replace('天', '日'))
    day = addDays(getStartOfWeek(now), offset + (date.startsWith('下') ? 7 : 0))
    if (date.startsWith('周') && day < getStartOfDay(now)) day = addDays(day, 7)
  } else if (date) day = addDays(getStartOfDay(now), ['今天', '明天', '后天'].indexOf(date))

  const from = readClock(text.slice(date.length).trim())
  if (!from || !Number.isFinite(+day)) return
  const start = new Date(day)
  start.setHours(from.hours, from.minutes)
  let end = new Date(+start + (duration > 0 ? duration : 60) * 60000)
  let rest = from.rest
  if (/^[-–—~～至到]/.test(rest)) {
    const until = readClock(rest.slice(1).trim(), from.prefix)
    if (!until) return
    end = new Date(day)
    end.setHours(until.hours, until.minutes)
    if (+end === +start) return
    if (end < start) end = addDays(end, 1)
    rest = until.rest
  }
  const place = /\s+[@＠](.+)$/.exec(rest)
  const name = place ? rest.slice(0, place.index) : rest
  const location = place?.[1]
  if (!name.trim()) return
  return { name: name.trim(), location: location?.trim(), start, end }
}
