/**
 * 事件块 — 拖拽移动+调整大小，组emoji在右上角
 */
import React, { useRef, useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { GripVertical, MapPin, Star } from 'lucide-react'
import { Event } from '../../types/event'
import useUIStore from '../../stores/uiStore'
import useEventStore from '../../stores/eventStore'
import useEventGroupStore from '../../stores/eventGroupStore'
import EventContextMenu from '../EventContextMenu'
import useLayoutStore from '../../stores/layoutStore'
import useGridDrag from './useGridDrag'

interface EventBlockItemProps {
  event: Event; onEdit?: (event: Event) => void
  isHighlighted?: boolean; compact?: boolean
  date?: Date; short?: boolean; tiny?: boolean; narrow?: boolean
  horizontal?: boolean
  continuesBefore?: boolean
  continuesAfter?: boolean
}

// Only offer a preview when the layout had to omit information. Keep it
// outside the clipped grid and out of the pointer path during a drag.
function useEventPreview() {
  const [anchor, setAnchor] = useState<DOMRect>()
  const pending = useRef<number>()
  const dismiss = React.useCallback(() => { clearTimeout(pending.current); setAnchor(undefined) }, [])
  const show = (el: HTMLElement) => {
    clearTimeout(pending.current)
    pending.current = window.setTimeout(() => {
      const omitted = [...el.querySelectorAll<HTMLElement>('.event-content .truncate, .event-clock > span:last-child')]
        .some(item => !item.getClientRects().length || item.scrollWidth > item.clientWidth || item.scrollHeight > item.clientHeight)
      if (omitted) setAnchor(el.getBoundingClientRect())
    }, 300)
  }
  useEffect(() => () => clearTimeout(pending.current), [])
  useEffect(() => {
    if (!anchor) return
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss() }
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('keydown', escape)
    }
  }, [anchor, dismiss])
  return { show, dismiss, anchor }
}

export default function EventBlockItem({ event, isHighlighted, compact, continuesBefore, continuesAfter, short, tiny, narrow, date, horizontal }: EventBlockItemProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const drag = useGridDrag()
  const { show, dismiss, anchor } = useEventPreview()
  const displayRoot = useUIStore(s => !continuesBefore || date?.toDateString() === s.currentDate.toDateString())
  const longPressTimerRef = useRef<number | null>(null)
  const longPressTriggeredRef = useRef(false)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const isMobile = useLayoutStore(s => s.isMobile)

  const setSelectedEvent = useUIStore((s) => s.setSelectedEvent)
  const selectedEventId = useUIStore((s) => s.selectedEventId)
  const selectedEventIds = useUIStore((s) => s.selectedEventIds)
  const toggleMultiSelect = useUIStore((s) => s.toggleMultiSelect)
  const showGroupEmoji = useUIStore((s) => s.showGroupEmoji)
  const flashEventId = useUIStore((s) => s.flashEventId)
  const setIsEventPanelOpen = useUIStore((s) => s.setIsEventPanelOpen)
  const setDraggedEvent = useUIStore((s) => s.setDraggedEvent)
  const eventChain = useEventStore((s) => event.chainId ? s.eventChains.get(event.chainId) : undefined)
  const eventType = useEventStore((s) => s.eventTypes.get(event.typeId))
  const groups = useEventGroupStore((s) => s.groups)
  const eventGroup = Array.from(groups.values()).find(g => g.eventIds.includes(event.id))
  const chainGroup = event.chainId ? Array.from(groups.values()).find(g => g.eventChainIds.includes(event.chainId)) : null
  const displayGroup = eventGroup || chainGroup

  const st = new Date(event.startTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  const et = new Date(event.endTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  const startDay = new Date(event.startTime).toDateString()
  const endDay = new Date(event.endTime).toDateString()
  const isMultiDay = startDay !== endDay
  const dayDiff = Math.round((new Date(endDay).getTime() - new Date(startDay).getTime()) / 86400000)
  const timeDisplay = !isMultiDay ? `${st} - ${et}` : dayDiff === 1 ? `${st} - 次日 ${et}` : `${st} - ${et} (+${dayDiff}天)`
  const clipToDay = isMobile && horizontal && isMultiDay
  const startLabel = clipToDay && continuesBefore ? '00:00' : st
  const endLabel = clipToDay && (continuesAfter || et === '00:00') ? '24:00' : et
  const baseColor = event.color || eventChain?.color || eventType?.color || '#3B82F6'
  const selected = selectedEventId === event.id || selectedEventIds.has(event.id)
  const appearance = {
    '--event-accent': baseColor,
  } as React.CSSProperties
  const stateClass = selected ? 'is-selected' : isHighlighted ? 'is-related' : ''
  const location = event.properties.location || event.properties['地点']
  const caption = [event.name, timeDisplay, location].filter(Boolean).join(' · ')

  const startResize = (e: React.PointerEvent, kind: 'top' | 'bottom') => {
    if (!date || (e.pointerType === 'touch' && selectedEventId !== event.id)) return
    drag.begin(e, { kind, date, event })
  }

  const startMove = (e: React.PointerEvent) => {
    if (!date || (e.pointerType === 'touch' && !(e.target as HTMLElement).closest('.touch-drag-handle'))) return
    drag.begin(e, { kind: 'move', date, event })
  }

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current)
    longPressTimerRef.current = null
    touchStartRef.current = null
  }

  const handleTouchStart = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || (e.target as HTMLElement).closest('.touch-drag-handle, .touch-resize-handle')) return
    drag.suppressClick.current = false
    longPressTriggeredRef.current = false
    touchStartRef.current = { x: e.clientX, y: e.clientY }
    longPressTimerRef.current = window.setTimeout(() => {
      setContextMenu({ x: e.clientX, y: e.clientY })
      navigator.vibrate?.(20)
      longPressTriggeredRef.current = true
      longPressTimerRef.current = null
    }, 550)
  }

  const handleTouchMove = (e: React.PointerEvent) => {
    const start = touchStartRef.current
    if (e.pointerType === 'touch' && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) clearLongPress()
  }

  useEffect(() => clearLongPress, [])

  const handleDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    setSelectedEvent(event.id)
    setIsEventPanelOpen(true)
  }

  // 生成 group 缩写（首字母拼音）
  const groupAbbr = displayGroup ? (displayGroup.name.slice(0, 2).toUpperCase()) : ''

  if (compact) {
    return (
      <div role="button" tabIndex={0} aria-label={`${event.name}，${timeDisplay}`} onDoubleClick={handleDoubleClick} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setSelectedEvent(event.id); setIsEventPanelOpen(true) } }} onClick={(e) => { e.stopPropagation(); if (e.ctrlKey || e.metaKey) toggleMultiSelect(event.id); else { setSelectedEvent(event.id); if (isMobile) setIsEventPanelOpen(true) } }}
        aria-pressed={selected} title={caption}
        className={`calendar-event is-compact ${stateClass} group relative px-1.5 py-1 text-xs font-medium cursor-pointer truncate`}
        style={appearance}>
        {eventType?.emoji && <span aria-hidden="true" className="month-event-icon">{eventType.emoji} </span>}{event.name}{event.isHighlight ? ' ⭐' : ''}
      </div>
    )
  }

  return (
    <>
      <div ref={containerRef}
        role="button" tabIndex={0} aria-label={`${event.name}，${timeDisplay}`} aria-pressed={selected} aria-description={location || undefined}
        onPointerEnter={e => { if (!isMobile && e.pointerType === 'mouse' && !e.buttons) show(e.currentTarget) }}
        onPointerLeave={dismiss}
        onFocus={e => { if (!isMobile && e.currentTarget.matches(':focus-visible')) show(e.currentTarget) }}
        onBlur={dismiss}
        onKeyDown={e => {
          if (e.target !== e.currentTarget) return
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedEvent(event.id); setIsEventPanelOpen(true) }
        }}
        draggable={!isMobile}
        onDragStart={(e) => {
          setDraggedEvent(event.id)
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', event.id)
        }}
        onPointerDown={e => { dismiss(); handleTouchStart(e); if (!(e.target as HTMLElement).closest('.touch-resize-handle, button')) startMove(e) }}
        onPointerMove={handleTouchMove}
        onPointerUp={clearLongPress}
        onPointerCancel={clearLongPress}
        onClick={(e) => {
          if (drag.suppressClick.current) { drag.suppressClick.current = false; return }
          if (longPressTriggeredRef.current) { longPressTriggeredRef.current = false; return }
          if (e.ctrlKey || e.metaKey) toggleMultiSelect(event.id)
          else {
            setSelectedEvent(event.id)
            if (isMobile) useUIStore.getState().setIsRightPanelOpen(true)
          }
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setContextMenu(prev => prev ? null : { x: e.clientX, y: e.clientY }) }}
        id={displayRoot ? `event-${event.id}` : undefined}
        data-size={tiny ? 'tiny' : short ? 'short' : undefined} data-narrow={narrow || undefined}
        data-before={continuesBefore || undefined} data-after={continuesAfter || undefined}
        className={`calendar-event event-block ${stateClass} group relative flex h-full select-none flex-col p-1.5 text-xs font-medium ${flashEventId === event.id ? 'animate-event-flash z-20' : ''}`}
        style={appearance}>

        {!continuesBefore && <div onPointerDown={e => startResize(e, 'top')} className="touch-resize-handle resize-start" />}
        {!continuesAfter && <div onPointerDown={e => startResize(e, 'bottom')} className="touch-resize-handle resize-end" />}

        {/* 中间拖拽区域 */}
        <div className="event-body cursor-grab active:cursor-grabbing flex-1 flex flex-col overflow-hidden" style={{ minHeight: 0 }}>
          <div className="event-content">
            <div className="font-bold flex items-start gap-1">
              {event.isHighlight ? <Star className="event-type-mark" size={13} fill="#fdbe49" color="#bb740a" aria-hidden="true" /> :
                !horizontal && eventType?.emoji && <span aria-hidden="true" className="event-type-mark">{eventType.emoji}</span>}
              <span className="truncate">{event.name}</span>
            </div>
            <div className="event-clock truncate">
              <span>{startLabel}</span>
              <span>{isMultiDay && !clipToDay ? timeDisplay.slice(st.length) : <><span className="time-dash">–</span>{endLabel}</>}</span>
            </div>
            {location && <div className="event-location"><MapPin size={12} aria-hidden="true" /><span className="truncate">{location}</span></div>}
          </div>
        </div>

        {isMobile && selectedEventId === event.id && (
          <button type="button" aria-label="拖动事件" onPointerDown={startMove}
            className="touch-drag-handle event-move-grip absolute bottom-3 right-1 z-20 flex h-8 w-8 items-center justify-center rounded-lg">
            <GripVertical className="h-4 w-4" />
          </button>
        )}

        {/* 右上角：事件组 emoji + 缩写，替代三点菜单 */}
        {showGroupEmoji && displayGroup && (
          <div className="event-group-mark flex items-center gap-0.5">
            <span className="text-[10px] leading-none">{displayGroup.emoji}</span>
            <span className="text-[9px] leading-none font-bold bg-white/20 px-1 rounded-sm">{groupAbbr}</span>
          </div>
        )}

      </div>
      {anchor && !contextMenu && createPortal(
        <div className="calendar-quick-look" aria-hidden="true" style={{
          ...appearance, left: Math.max(12, Math.min(innerWidth - 264, anchor.left + anchor.width / 2 - 126)),
          ...(anchor.top > 170 ? { bottom: innerHeight - anchor.top + 7 } : { top: Math.min(innerHeight - 164, anchor.bottom + 7) }),
        }}>
          <strong>{event.name}</strong>
          <div>{timeDisplay}</div>
          {location && <div className="event-location"><MapPin size={13} /><span className="truncate">{location}</span></div>}
        </div>, document.body)}
      {contextMenu && <EventContextMenu event={event} position={contextMenu} anchorRef={containerRef as React.RefObject<HTMLElement>} onClose={() => setContextMenu(null)} onEdit={() => {
        useUIStore.getState().setSelectedEvent(event.id)
        useUIStore.getState().setIsEventPanelOpen(true)
        setContextMenu(null)
      }} />}
    </>
  )
}
