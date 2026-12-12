/**
 * 事件块 — 拖拽移动+调整大小，组emoji在右上角
 */
import React, { useRef, useState, useEffect } from 'react'
import { GripVertical, MapPin, Star } from 'lucide-react'
import { Event } from '../../types/event'
import useUIStore from '../../stores/uiStore'
import useEventStore from '../../stores/eventStore'
import useEventGroupStore from '../../stores/eventGroupStore'
import EventContextMenu from '../EventContextMenu'
import useLayoutStore from '../../stores/layoutStore'
import useGridDrag from './useGridDrag'
import { readableEventText } from '../../utils/colorContrast'

interface EventBlockItemProps {
  event: Event; onEdit?: (event: Event) => void
  isHighlighted?: boolean; compact?: boolean
  date?: Date; short?: boolean; tiny?: boolean; narrow?: boolean
  continuesBefore?: boolean
  continuesAfter?: boolean
}

export default function EventBlockItem({ event, isHighlighted, compact, continuesBefore, continuesAfter, short, tiny, narrow, date }: EventBlockItemProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const drag = useGridDrag()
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
  const baseColor = event.color || eventChain?.color || eventType?.color || '#3B82F6'
  const selected = selectedEventId === event.id || selectedEventIds.has(event.id)
  const appearance = {
    '--event-accent': baseColor,
    '--event-ink': readableEventText(baseColor),
    '--event-rail': event.isHighlight ? '#fbbf24' : '#ffffff38',
  } as React.CSSProperties
  const stateClass = selected ? 'is-selected' : isHighlighted ? 'is-related' : ''
  const caption = `${event.name} · ${timeDisplay}`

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
      {drag.ghost}
      <div ref={containerRef}
        role="button" tabIndex={0} aria-label={`${event.name}，${timeDisplay}`} aria-pressed={selected} title={caption}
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
        onPointerDown={handleTouchStart}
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
        className={`calendar-event event-block ${stateClass} group relative flex h-full select-none flex-col p-1.5 text-xs font-medium ${flashEventId === event.id ? 'animate-event-flash z-20' : ''}`}
        style={{
          ...appearance,
          borderTopLeftRadius: continuesBefore ? 0 : undefined,
          borderTopRightRadius: continuesBefore ? 0 : undefined,
          borderBottomLeftRadius: continuesAfter ? 0 : undefined,
          borderBottomRightRadius: continuesAfter ? 0 : undefined,
        }}>

        {/* 上边缘调整手柄 */}
        {!continuesBefore && <div onPointerDown={e => startResize(e, 'top')} className="touch-resize-handle absolute top-0 left-0 right-0 h-3 desktop:h-2 cursor-ns-resize hover:bg-white/20 rounded-t-lg z-10" />}
        {/* 下边缘调整手柄 */}
        {!continuesAfter && <div onPointerDown={e => startResize(e, 'bottom')} className="touch-resize-handle absolute bottom-0 left-0 right-0 h-3 desktop:h-2 cursor-ns-resize hover:bg-white/20 rounded-b-lg z-10" />}

        {/* 跨天延续指示器 */}
        {continuesBefore && <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-b from-white/20 to-transparent pointer-events-none" />}
        {continuesAfter && <div className="absolute bottom-0 left-0 right-0 h-2 bg-gradient-to-b from-transparent to-white/20 pointer-events-none" />}

        {/* 中间拖拽区域 */}
        <div onPointerDown={startMove} className="event-body cursor-grab active:cursor-grabbing flex-1 flex flex-col overflow-hidden" style={{ minHeight: 0 }}>
          <div className="event-content">
            <div className="font-bold flex items-start gap-1">
              {event.isHighlight ? <Star className="event-type-mark" size={13} fill="#fdbe49" color="#bb740a" aria-hidden="true" /> :
                eventType?.emoji && <span aria-hidden="true" className="event-type-mark">{eventType.emoji}</span>}
              <span className="truncate">{event.name}</span>
            </div>
            <div className="event-clock truncate">{timeDisplay}</div>
            {(event.properties.location || event.properties['地点']) && <div className="event-location"><MapPin size={12} aria-hidden="true" /><span className="truncate">{event.properties.location || event.properties['地点']}</span></div>}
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
      {contextMenu && <EventContextMenu event={event} position={contextMenu} anchorRef={containerRef as React.RefObject<HTMLElement>} onClose={() => setContextMenu(null)} onEdit={() => {
        useUIStore.getState().setSelectedEvent(event.id)
        useUIStore.getState().setIsEventPanelOpen(true)
        setContextMenu(null)
      }} />}
    </>
  )
}
