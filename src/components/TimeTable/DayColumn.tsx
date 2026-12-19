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
import { compactDay, periodCards, rowCaptions, timelineLayout } from '../../utils/timelineLayout'
import useDismissiblePanel from '../../utils/useDismissiblePanel'
import ModalShell from '../ModalShell'
import useGridDrag from './useGridDrag'
import { openNewEventAt } from '../../app/commands'

interface DayColumnProps { date: Date; events: Event[]; slotHeight: number; now: Date; rowWidth?: number; firstHour?: number; compact?: boolean }
function TimeMark({ event, style }: { event: Event; style: React.CSSProperties }) {
  const color = useEventStore(s => event.color || s.eventChains.get(event.chainId)?.color || s.eventTypes.get(event.typeId)?.color || '#3B82F6')
  return <i style={{ ...style, backgroundColor: color }} />
}

const HOURS = Array.from({ length: 24 }, (_, i) => i)
export default function DayColumn({ date, events, slotHeight: slotH, now, rowWidth, firstHour = 0, compact }: DayColumnProps) {
  const horizontal = rowWidth !== undefined
  const drag = useGridDrag()
  const mobile = useLayoutStore(s => s.isMobile)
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
  const { blocks, overflow, slots } = useMemo(() => timelineLayout(events, date, selectedEventId), [events, date, selectedEventId])
  const captions = horizontal && !mobile && !compact ? rowCaptions(blocks, rowWidth, firstHour) : []
  const shelf = horizontal && compact ? compactDay(slots, rowWidth, selectedEventId) : null
  const periods = horizontal && mobile ? periodCards(slots, firstHour, selectedEventId) : null
  const popupTitle = shelf || periods ? `${date.getMonth() + 1}月${date.getDate()}日的日程` : '重叠日程'
  const percent = (minutes: number) => `${minutes * 100 / ((24 - firstHour) * 60)}%`
  const position = (minutes: number) => percent(minutes - firstHour * 60)
  const minute = now.getHours() * 60 + now.getMinutes()

  function createAt(h: number) {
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

  function eventItem(b: typeof slots[number], narrow = false) {
    return <EventBlockItem key={b.event.id} date={date} event={b.event} horizontal={horizontal}
      short={!horizontal && b.to - b.from < 45} tiny={!horizontal && b.to - b.from < 25}
      narrow={narrow}
      isHighlighted={highlightedChainId === b.event.chainId && b.event.id !== selectedEventId}
      continuesBefore={b.continuesBefore} continuesAfter={b.continuesAfter} />
  }

  function more(hidden: number) {
    return hidden > 0 && <button type="button" className="shelf-more"
      aria-label={`查看${date.getMonth() + 1}月${date.getDate()}日的全部 ${slots.length} 项日程`}
      onClick={() => setExpandPopup(slots.map(s => s.event.id))}>+{hidden}</button>
  }

  return (
    <div data-day-column data-first-hour={firstHour} data-slot-height={horizontal ? undefined : slotH} className={`calendar-day-column relative ${date.getDay() === 0 || date.getDay() === 6 ? 'is-weekend' : ''} ${now.toDateString() === date.toDateString() ? 'is-today' : ''}`} style={horizontal ? { gridTemplateColumns: `repeat(${24 - firstHour}, minmax(0, 1fr))` } : { minHeight: totalH }}>
      {!horizontal && <OffscreenEvents date={date} events={events} height={totalH} />}
      {HOURS.slice(firstHour).map(hour => (
          <div key={hour} data-hour={hour} className="calendar-slot relative group cursor-pointer"
          data-period={mobile && !horizontal ? hour - hour % 6 : undefined}
          style={periods ? { gridRow: 1, gridColumn: hour - firstHour + 1 } : horizontal ? undefined : { height: slotH }}
          onPointerDown={event => {
            if (event.pointerType === 'touch') { drag.suppressClick.current = false; startSlotLongPress(event, hour) }
            else drag.begin(event, { kind: 'create', date })
          }}
          onPointerMove={moveSlotTouch}
          onPointerUp={clearSlotLongPress}
          onPointerCancel={clearSlotLongPress}
          onClick={e => {
            if (drag.suppressClick.current || blankMenu) return
            const ui = useUIStore.getState()
            ui.setSelectedEvent(undefined)
            ui.clearMultiSelect()
            if (mobile) createAt(hour)
          }}
          onDoubleClick={() => { if (!mobile) createAt(hour) }}
          onContextMenu={e => { if ((e.target as HTMLElement).closest('.event-block')) return; e.preventDefault(); e.stopPropagation(); setBlankMenu({ x: e.clientX, y: e.clientY, hour }) }}>
          <span className="slot-hint" aria-hidden="true"><Plus size={14} />{String(hour).padStart(2, '0')}:00</span>
        </div>
      ))}
      {now.toDateString() === date.toDateString() && <div data-current-time role="img" aria-label={`当前时间 ${now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`} className="calendar-now-line" style={horizontal ? { left: position(minute) } : { top: minute * slotH / 60 }}><span /></div>}
      {shelf || periods ? <>
        <div className="day-strip" aria-hidden="true">
          {blocks.map(b => <TimeMark key={b.event.id} event={b.event} style={{
            left: position(b.from), width: percent(b.to - b.from), top: `${b.left}%`, height: `${b.width}%`,
          }} />)}
        </div>
        {periods && <div className="day-periods">
          {periods.map(({ hour, label, visible, hidden }) => <div key={hour} data-period={hour}>
            {visible.length > 0 && <div className="period-events" role="group" aria-label={label}>
              {visible.map(b => eventItem(b))}
              {more(hidden)}
            </div>}
          </div>)}
        </div>}
        {shelf && <div className="day-shelf">
          {shelf.map(b => eventItem(b))}
          {more(slots.length - shelf.length)}
        </div>}
      </> : blocks.map((b, i) => (
        <div key={b.event.id} data-stacked={horizontal && b.width < 100 ? true : undefined} className={horizontal ? 'row-span' : 'pointer-events-auto absolute px-0.5'}
          data-marker={captions[i]?.anchor}
          style={{ zIndex: selectedEventId === b.event.id ? 10 : (highlightedChainId === b.event.chainId ? 5 : 1),
            ...(horizontal ? {
              left: position(b.from), width: percent(b.to - b.from),
              top: `${b.left}%`, height: `${b.width}%`,
              '--before': `${captions[i].before}px`, '--after': `${captions[i].after}px`,
            } : { top: b.from * slotH / 60, left: `${b.left}%`, width: `${b.width}%`, height: Math.max((b.to - b.from) * slotH / 60 - 1, 15) }) }}>
          {eventItem(b, !horizontal && b.width < 60)}
        </div>
      ))}
      {!shelf && !periods && overflow.map(run => <button key={run.from} type="button" aria-label={`查看该时段的 ${run.ids.length} 项日程，其中 ${run.hidden} 项已折叠`}
        className="calendar-overflow" style={horizontal ? { left: `min(${position(run.from)}, 100% - 30px)`, width: percent(run.to - run.from) } : { top: run.from * slotH / 60, height: Math.max((run.to - run.from) * slotH / 60 - 1, 22) }}
        onClick={() => setExpandPopup(run.ids)}>+{run.hidden}</button>)}
      {expandPopup && createPortal(<ModalShell title={popupTitle} onClose={() => setExpandPopup(null)} className="modal-backdrop z-[120]">
        <div className="overlap-dialog animate-modal-panel">
          <div className="flex items-center justify-between"><h2>{popupTitle}</h2><button onClick={() => setExpandPopup(null)}>关闭</button></div>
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
          <p className="px-3 pt-2 text-xs font-semibold text-slate-500">{date.getMonth() + 1}月{date.getDate()}日 · {String(blankMenu.hour).padStart(2, '0')}:00</p>
          <button onClick={() => { createAt(blankMenu.hour); setBlankMenu(null) }} className="flex items-center gap-2 w-full px-3 py-2 min-h-11 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50 text-xs rounded-t-lg"><Plus className="w-3.5 h-3.5 text-blue-500" /> 在此新建事件</button>
          {clipboardEvent && (
            <button onClick={() => { const start = new Date(date); start.setHours(blankMenu.hour, 0, 0, 0); const e = useEventStore.getState().pasteEvent(start); if (e) { const gid = useEventGroupStore.getState().ensureActiveGroup(); useEventGroupStore.getState().addEventToGroup(gid, e.id) }; setBlankMenu(null) }}
              className="flex items-center gap-2 w-full px-3 py-2 min-h-11 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50 text-xs rounded-b-lg"><ClipboardPaste className="w-3.5 h-3.5 text-purple-500" /> 粘贴事件到此</button>
          )}
        </div>, document.body
      )}
    </div>
  )
}
