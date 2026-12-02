/**
 * 键盘快捷键处理
 */
import { useEffect } from 'react'
import useEventStore from '../stores/eventStore'
import useEventGroupStore from '../stores/eventGroupStore'
import useUIStore from '../stores/uiStore'
import { sideSelection } from '../stores/sideSelection'
import { calendarRange, eventsInView } from '../utils/calendarView'
import { openNewEvent, runHistory } from '../app/commands'

export default function KeyboardShortcuts() {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Native text editing, IME composition and modal actions own their keystrokes.
      if (e.defaultPrevented || e.isComposing) return
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"], [data-dismiss-panel]')) return
      if (document.querySelector('[aria-modal="true"]')) return
      const ui = useUIStore.getState()
      if (ui.isSettingsOpen || ui.isMobileToolsOpen || ui.dialogConfig) return
      const ctrl = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      const store = useEventStore.getState()

      if (ctrl && (key === 'f' || key === 'k')) {
        e.preventDefault()
        useUIStore.getState().setIsSearchOpen(true)
      }

      if (ctrl && key === 'n') {
        e.preventDefault()
        if (!ui.isEventPanelOpen) openNewEvent()
      }

      if (ctrl && key === 'a') {
        e.preventDefault()
        const range = calendarRange(ui.currentDate, ui.viewMode, ui.calendarDayCount)
        const visible = eventsInView(store.events.values(), useEventGroupStore.getState().groups, ui.hiddenGroupIds, ui.filterTypeIds, range)
        ui.clearMultiSelect()
        visible.forEach(event => ui.toggleMultiSelect(event.id))
      }

      if (ctrl && key === 'c') {
        const uis = useUIStore.getState()
        const eventId = uis.selectedEventId
        if (eventId && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
          store.copyEvent(eventId)
        }
      }

      if (ctrl && key === 'x') {
        const uis = useUIStore.getState()
        const eventId = uis.selectedEventId
        if (eventId && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
          store.cutEvent(eventId)
          uis.setSelectedEvent(undefined)
        }
      }

      if (ctrl && key === 'v') {
        if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
          const pasted = store.pasteEvent()
          if (pasted) { e.preventDefault(); ui.setSelectedEvent(pasted.id); ui.addToast('已粘贴日程', '撤销', () => useEventStore.getState().undo()) }
        }
      }

      if (ctrl && (key === 'z' || key === 'y')) {
        e.preventDefault()
        runHistory(key === 'z' && !e.shiftKey ? 'undo' : 'redo')
      }

      if (e.key === 'Delete' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        const uis = useUIStore.getState()
        const estore = useEventStore.getState()
        const gstore = useEventGroupStore.getState()

        // 1. 多选事件 → 批量删除
        if (uis.selectedEventIds.size > 0) {
          const ids = Array.from(uis.selectedEventIds)
          estore.deleteEvents(ids)
          uis.clearMultiSelect()
          uis.addToast(`已删除 ${ids.length} 个事件 · Ctrl+Z 撤回`, '撤回', () => { estore.undo() })
          return
        }

        // 2. 单选事件
        const eventId = uis.selectedEventId
        if (eventId) {
          estore.deleteEvent(eventId)
          uis.setSelectedEvent(undefined)
          uis.addToast('已删除事件 · Ctrl+Z 撤回', '撤回', () => { estore.undo() })
          return
        }

        // 3. 侧栏多选/单选事件链
        const chainIds = Array.from(sideSelection.chainIds)
        if (chainIds.length > 0) {
          estore.deleteEventChains(chainIds)
          sideSelection.chainIds = new Set()
          uis.addToast(`已删除 ${chainIds.length} 个事件链 · Ctrl+Z 撤回`, '撤回', () => { estore.undo() })
          return
        }

        // 4. 侧栏多选/单选事件组
        const groupIds = Array.from(sideSelection.groupIds)
        if (groupIds.length > 0) {
          gstore.deleteGroups(groupIds)
          sideSelection.groupIds = new Set()
          uis.addToast(`已删除 ${groupIds.length} 个事件组 · Ctrl+Z 撤回`, '撤回', () => { estore.undo() })
          return
        }

        // 5. 侧栏多选/单选事件类型
        const typeIds = Array.from(sideSelection.typeIds)
        if (typeIds.length > 0) {
          estore.deleteEventTypes(typeIds)
          sideSelection.typeIds = new Set()
          uis.addToast(`已删除 ${typeIds.length} 个事件类型 · Ctrl+Z 撤回`, '撤回', () => { estore.undo() })
          return
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return null
}
