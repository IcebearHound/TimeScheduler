import { scrollToEventBlock } from './scrollTarget'
import useUIStore from '../stores/uiStore'
import useEventStore from '../stores/eventStore'
import useEventGroupStore from '../stores/eventGroupStore'
import type { ViewMode } from '../types/calendar'

export function navigateToEvent(eventId: string, view?: ViewMode) {
  const ui = useUIStore.getState()
  const es = useEventStore.getState()
  const event = es.getEvent(eventId)
  if (!event) return
  // Reveal filtered events before scrolling so search and Agent results remain reachable.
  if (ui.filterTypeIds.has(event.typeId)) ui.removeTypeFilter(event.typeId)
  const hidden = new Set(ui.hiddenGroupIds)
  for (const group of useEventGroupStore.getState().groups.values()) {
    if (group.eventIds.includes(eventId) || group.eventChainIds.includes(event.chainId)) hidden.delete(group.id)
  }
  if (hidden.size !== ui.hiddenGroupIds.size) ui.setHiddenGroupIds(hidden)
  scrollToEventBlock(eventId)
  if (view) ui.setViewMode(view)
  else if (ui.viewMode === 'month') ui.setViewMode('day')
  ui.setFlashEventId(eventId)
  ui.setCurrentDate(new Date(event.startTime))
  ui.setSelectedEvent(eventId)
}

export function navigateToChain(chainId: string, view?: ViewMode) {
  const [first] = useEventStore.getState().getEventsByChain(chainId)
  if (first) navigateToEvent(first.id, view)
}

export function navigateToGroup(groupId: string) {
  const gs = useEventGroupStore.getState()
  if (!gs.getGroup(groupId)) return
  gs.setActiveGroup(groupId)
}

export function navigateToType(typeId: string) {
  const ui = useUIStore.getState()
  ui.setTypeToEditId(typeId)
  ui.setIsTypeManagerOpen(true)
}
