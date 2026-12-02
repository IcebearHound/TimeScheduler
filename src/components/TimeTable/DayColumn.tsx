import useLayoutStore from '../../stores/layoutStore'
import React, { useMemo, useRef, useState, useEffect } from 'react'
import { Plus, ClipboardPaste } from 'lucide-react'
import { Event } from '../../types/event'
import EventBlockItem from './EventBlockItem'
import OffscreenEvents from './OffscreenEvents'
import useUIStore from '../../stores/uiStore'
import useEventStore from '../../stores/eventStore'
import useEventGroupStore from '../../stores/eventGroupStore'
import { createPortal } from 'react-dom'
import { timelineLayout } from '../../utils/timelineLayout'
import useDismissiblePanel from '../../utils/useDismissiblePanel'
import ModalShell from '../ModalShell'
import { openNewEventAt } from '../../app/commands'

interface DayColumnProps { date: Date; events: Event[]; slotHeight: number; now: Date }
const HOURS = Array.from({ length: 24 }, (_, i) => i)
export default function DayColumn({ date, events, slotHeight: slotH, now }: DayColumnProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const blankMenuRef = useRef<HTMLDivElement>(null)
  const slotLongPressRef = useRef<number | null>(null)
  const slotTouchStartRef = useRef<{ x: number; y: number } | null>(null)
  const [blankMenu, setBlankMenu] = useState<{ x: number; y: number; hour: number } | null>(null)
  const [expandPopup, setExpandPopup] = useState<string[] | null>(null)
  const selectedEventId = useUIStore((s) => s.selectedEventId)
  const clipboardEvent = useEventStore((s) => s.clipboardEvent)

  useEffect(() => { if (!blankMenu) return; const h = (e: MouseEvent) => { if (blankMenuRef.current && !blankMenuRef.current.contains(e.target as Node)) setBlankMenu(null) }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [blankMenu])

  useDismissiblePanel(blankMenuRef, !!blankMenu, () => setBlankMenu(null))
  const highlightedChainId = useEventStore(s => selectedEventId ? s.events.get(selectedEventId)?.chainId || null : null)
  const totalH = 24 * slotH
  const { blocks, overflow } = useMemo(() => timelineLayout(events, date, selectedEventId), [events, date, selectedEventId])

  function handleDoubleClickSlot(h: number) {
    const start = new Date(date)
    start.setHours(h, 0, 0, 0)
    openNewEventAt(start)
  }

  const clearSlotLongPress = () => {
    if (slotLongPressRef.current !== null) window.clearTimeout(slotLongPressRef.current)
    slotLongPressRef.current = null
    slotTouchStartRef.current = null
  }

  const startSlotLongPress = (event: React.PointerEvent, hour: number) => {
    if (event.pointerType !== 'touch' || (event.target as HTMLElement).closest('.event-block, button')) return
    slotTouchStartRef.current = { x: event.clientX, y: event.clientY }
    slotLongPressRef.current = window.setTimeout(() => {
      setBlankMenu({ x: event.clientX, y: event.clientY, hour })
      navigator.vibrate?.(20)
      slotLongPressRef.current = null
    }, 550)
  }

  const moveSlotTouch = (event: React.PointerEvent) => {
    const start = slotTouchStartRef.current
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) clearSlotLongPress()
  }

  useEffect(() => clearSlotLongPress, [])

  return (
    <div ref={containerRef} data-day-column data-slot-height={slotH} className={`calendar-day-column relative ${now.toDateString() === date.toDateString() ? 'is-today' : ''}`} style={{ minHeight: totalH }}>
      <OffscreenEvents date={date} events={events} height={totalH} />
      {HOURS.map(hour => (
          <div key={hour} className="calendar-slot relative group cursor-pointer"
          style={{ height: slotH }}
          onPointerDown={event => startSlotLongPress(event, hour)}
          onPointerMove={moveSlotTouch}
          onPointerUp={clearSlotLongPress}
          onPointerCancel={clearSlotLongPress}
          onClick={e => {
            if ((e.target as HTMLElement).closest('.event-block')) return
            useUIStore.getState().setSelectedEvent(undefined)
            useUIStore.getState().clearMultiSelect()
          }}
          onDoubleClick={e => { if ((e.target as HTMLElement).closest('.event-block') || (e.target as HTMLElement).closest('button')) return; handleDoubleClickSlot(hour) }}
          onContextMenu={e => { if ((e.target as HTMLElement).closest('.event-block')) return; e.preventDefault(); e.stopPropagation(); setBlankMenu({ x: e.clientX, y: e.clientY, hour }) }}>
          <div className="absolute inset-0 opacity-0 group-hover:opacity-100 bg-accent-400/5 flex items-center justify-center text-blue-600 dark:text-blue-400 text-xs font-medium transition-all pointer-events-none"><span className="hidden desktop:inline">双击创建事件</span><span className="desktop:hidden">长按创建事件</span></div>
        </div>
      ))}
      {now.toDateString() === date.toDateString() && <div data-current-time role="img" aria-label={`当前时间 ${now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`} className="calendar-now-line" style={{ top: (now.getHours() + now.getMinutes() / 60) * slotH }}><span /></div>}
      {blocks.map(b => (
        <div key={b.event.id} className="pointer-events-auto absolute px-0.5"
          style={{ top: b.from * slotH / 60, left: `${b.left}%`, width: `${b.width}%`, height: Math.max((b.to - b.from) * slotH / 60 - 1, 18), zIndex: selectedEventId === b.event.id ? 10 : (highlightedChainId === b.event.chainId && b.event.id !== selectedEventId ? 5 : 1) }}>
          <EventBlockItem event={b.event} isHighlighted={highlightedChainId === b.event.chainId && b.event.id !== selectedEventId} continuesBefore={b.continuesBefore} continuesAfter={b.continuesAfter} />
        </div>
      ))}
      {overflow.map(run => <button key={run.from} type="button" aria-label={`查看该时段的 ${run.ids.length} 项日程，其中 ${run.hidden} 项已折叠`}
        className="calendar-overflow" style={{ top: run.from * slotH / 60, height: Math.max((run.to - run.from) * slotH / 60 - 1, 22) }}
        onClick={() => setExpandPopup(run.ids)}>+{run.hidden}</button>)}
      {expandPopup && createPortal(<ModalShell title="重叠日程" onClose={() => setExpandPopup(null)} className="modal-backdrop z-[120]">
        <div className="overlap-dialog animate-modal-panel">
          <div className="flex items-center justify-between"><h2>重叠日程</h2><button onClick={() => setExpandPopup(null)}>关闭</button></div>
          <ul>{expandPopup.map(id => {
            const store = useEventStore.getState(), item = store.getEvent(id)
            if (!item) return null
            const type = store.getEventType(item.typeId), chain = store.getEventChain(item.chainId)
            const group = Array.from(useEventGroupStore.getState().groups.values()).find(g => g.eventIds.includes(id) || g.eventChainIds.includes(item.chainId))
            return <li key={id}><button onClick={() => {
              setExpandPopup(null)
              const ui = useUIStore.getState(); ui.setSelectedEvent(id); ui.openRightPanelTab('details')
            }}><span>{type?.emoji}</span><span><strong>{item.name}{item.isHighlight && ' ⭐'}</strong>
            <small>{item.startTime.toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit'})} – {item.endTime.toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit'})}{chain && ' · ' + chain.name}{group && ' · ' + group.name}</small></span></button></li>
          })}</ul>
        </div>
      </ModalShell>, document.body)}
      {blankMenu && createPortal(
        <div ref={blankMenuRef} className="fixed bg-white/95 dark:bg-slate-800/95 backdrop-blur-md rounded-xl shadow-overlay z-[85] border border-slate-200/60 dark:border-slate-700/60 min-w-44"
          style={{ left: useLayoutStore.getState().isMobile ? 16 : Math.min(blankMenu.x, window.innerWidth - 180), right: useLayoutStore.getState().isMobile ? 16 : undefined, top: useLayoutStore.getState().isMobile ? Math.min(blankMenu.y, window.innerHeight - 180) : Math.min(blankMenu.y, window.innerHeight - 120) }}>
          <button onClick={() => { handleDoubleClickSlot(blankMenu.hour); setBlankMenu(null) }} className="flex items-center gap-2 w-full px-3 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50 text-xs rounded-t-lg"><Plus className="w-3.5 h-3.5 text-blue-500" /> 在此新建事件</button>
          {clipboardEvent && (
            <button onClick={() => { const start = new Date(date); start.setHours(blankMenu.hour, 0, 0, 0); const e = useEventStore.getState().pasteEvent(start); if (e) { const gid = useEventGroupStore.getState().ensureActiveGroup(); useEventGroupStore.getState().addEventToGroup(gid, e.id) }; setBlankMenu(null) }}
              className="flex items-center gap-2 w-full px-3 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50 text-xs rounded-b-lg"><ClipboardPaste className="w-3.5 h-3.5 text-purple-500" /> 粘贴事件到此</button>
          )}
        </div>, document.body
      )}
    </div>
  )
}
