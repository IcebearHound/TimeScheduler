import { useMemo } from 'react'
import useEventStore from '../../stores/eventStore'
import { nextAvailable } from '../../utils/availability'
import { formatDate } from '../../utils/dateUtils'
import useNow from '../../utils/useNow'

export const toLocalDT = (date: Date) => Number.isFinite(+date) ? formatDate(date, 'YYYY-MM-DDTHH:mm') : ''

/** The quick inspector and full editor use the same unfiltered calendar. */
export function useEventSchedule(start: string, end: string, eventId?: string) {
  const events = useEventStore(s => s.events)
  const now = useNow()
  const duration = (+new Date(end) - +new Date(start)) / 60000
  const overlaps = useMemo(() => {
    const from = new Date(start), until = new Date(end)
    return until > from ? [...events.values()].filter(event =>
      event.id !== eventId && event.startTime < until && event.endTime > from) : []
  }, [start, end, eventId, events])
  const alternative = useMemo(() => overlaps.length
    ? nextAvailable(events.values(), new Date(start), duration, now, eventId) : undefined,
    [events, overlaps, start, duration, now, eventId])
  return { start, end, now, duration, overlaps, alternative }
}
