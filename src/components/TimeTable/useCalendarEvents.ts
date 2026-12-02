import { useMemo } from 'react'
import useEventStore from '../../stores/eventStore'
import useEventGroupStore from '../../stores/eventGroupStore'
import useUIStore from '../../stores/uiStore'
import { calendarRange, eventsInView } from '../../utils/calendarView'
import type { ViewMode } from '../../types/calendar'

export default function useCalendarEvents(date: Date, mode: ViewMode, count = 1) {
  const events = useEventStore(s => s.events)
  const groups = useEventGroupStore(s => s.groups)
  const hiddenTypes = useUIStore(s => s.filterTypeIds)
  const hiddenGroups = useUIStore(s => s.hiddenGroupIds)
  return useMemo(() => eventsInView(events.values(), groups, hiddenGroups, hiddenTypes, calendarRange(date, mode, count)), [events, groups, hiddenGroups, hiddenTypes, date, mode, count])
}
