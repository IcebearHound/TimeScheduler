import React, { useState, useEffect, useCallback, useRef } from 'react'
import { Circle, CheckCircle2, Clock, MapPin, User, BookOpen, Star, Bell, Link, ChevronDown, ChevronRight, Plus, Settings, Pencil, X } from 'lucide-react'
import useUIStore from '../stores/uiStore'
import useEventStore from '../stores/eventStore'
import useEventGroupStore from '../stores/eventGroupStore'
import TodoView from './TodoView'
import ReminderQuickPicker from './EventForm/ReminderQuickPicker'
import EventTimeFields from './EventForm/EventTimeFields'
import { toLocalDT, useEventSchedule } from './EventForm/useEventSchedule'
import './inspector.css'
import { scrollToEventBlock } from '../utils/scrollTarget'
import { readableEventText } from '../utils/colorContrast'
import { EventDraft, eventDraft, eventDraftChanges, isCompletionField } from '../utils/eventDraft'
import type { Event } from '../types/event'
import { completionProperties, courseTaskCompleted, courseTaskKind } from '../utils/courseTasks'

const PROP_ICON_MAP: Record<string, React.ReactNode> = {
  MapPin: <MapPin className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 flex-shrink-0" />,
  User: <User className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 flex-shrink-0" />,
  BookOpen: <BookOpen className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 flex-shrink-0" />,
  Clock: <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 flex-shrink-0" />,
  Bell: <Bell className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 flex-shrink-0" />,
  Link: <Link className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 flex-shrink-0" />,
  Star: <Star className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 flex-shrink-0" />,
}

const FIELD_LABELS: Record<string, string> = {
  location: '地点', teacher: '授课老师', courseCode: '课序号',
  examForm: '考试形式', supervisor: '监考老师',
  labTeacher: '实验指导老师', labContent: '实验内容',
  notes: '备注',
}

const CN_TO_EN: Record<string, string> = {
  '地点': 'location', '授课老师': 'teacher', '课序号': 'courseCode',
  '考试形式': 'examForm', '监考老师': 'supervisor',
  '实验指导老师': 'labTeacher', '实验内容': 'labContent',
}

export default function RightPanel() {
  const selectedEventId = useUIStore((s) => s.selectedEventId)
  const setSelectedEvent = useUIStore((s) => s.setSelectedEvent)
  const setCurrentDate = useUIStore((s) => s.setCurrentDate)
  const setIsTypeManagerOpen = useUIStore((s) => s.setIsTypeManagerOpen)
  const setFlashEventId = useUIStore((s) => s.setFlashEventId)
  const events = useEventStore((s) => s.events)
  const event = selectedEventId ? events.get(selectedEventId) : undefined
  const eventStore = useEventStore.getState()
  const chain = event ? eventStore.getEventChain(event.chainId) : undefined
  const groups = useEventGroupStore((s) => s.groups)
  const allChains = useEventStore((s) => Array.from(s.eventChains.values()))
  const eventGroup = event ? Array.from(groups.values()).find(g => g.eventIds.includes(event.id)) : undefined
  const chainGroup = event?.chainId ? Array.from(groups.values()).find(g => g.eventChainIds.includes(event.chainId)) : undefined
  const displayGroup = eventGroup || chainGroup
  const allTypes = useEventStore((s) => Array.from(s.eventTypes.values()))

  const [loadedEventId, setLoadedEventId] = useState<string>()
  const baseDraft = useRef<{ id: string; value: EventDraft }>()
  const [saveConflict, setSaveConflict] = useState(false)
  const [editName, setEditName] = useState('')
  const [editProps, setEditProps] = useState<Record<string, string>>({})
  const [editTypeId, setEditTypeId] = useState('')
  const [editChainId, setEditChainId] = useState('')
  const type = eventStore.getEventType(editTypeId)
  const [editReminders, setEditReminders] = useState(event?.reminders || [])
  const [showTimeEdit, setShowTimeEdit] = useState(false)
  const [editStartTime, setEditStartTime] = useState(event?.startTime || new Date())
  const [editEndTime, setEditEndTime] = useState(event?.endTime || new Date())
  const schedule = useEventSchedule(toLocalDT(editStartTime), toLocalDT(editEndTime), selectedEventId)
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set(['properties', 'timeline']))
  const [newPropName, setNewPropName] = useState('')
  const toggleSection = (key: string) => setCollapsedSections(prev => {
    const n = new Set(prev)
    if (n.has(key)) n.delete(key); else n.add(key)
    return n
  })
  const metroBarRef = useRef<HTMLDivElement>(null)
  const metroButtonRefs = useRef<Map<string, HTMLElement>>(new Map())
  const tooltipTimer = useRef(0)
  const [hoveredMetroEventId, setHoveredMetroEventId] = useState<string | null>(null)

  const isExtra = (field: string) => field !== 'location' && field !== 'notes' && !isCompletionField(field)
  const propFields = (type?.propertyFields ?? []).map(f => {
    const name = typeof f === 'string' ? f : f.name
    return { field: CN_TO_EN[name] || name, icon: typeof f === 'string' ? undefined : f.icon }
  }).filter(({ field }) => isExtra(field))
  const customKeys = Object.keys(editProps).filter(k => isExtra(k) && !propFields.some(p => p.field === k))

  const loadDraft = useCallback((source: Event) => {
    const value = eventDraft(source)
    baseDraft.current = { id: source.id, value }
    setLoadedEventId(source.id); setEditName(value.name)
    setEditProps(value.properties as Record<string, string>); setEditTypeId(value.typeId); setEditChainId(value.chainId)
    setEditReminders(value.reminders); setEditStartTime(new Date(value.startTime)); setEditEndTime(new Date(value.endTime)); setSaveConflict(false)
  }, [])

  useEffect(() => {
    if (!event) return
    const base = baseDraft.current
    const draft = { name: editName, properties: editProps, typeId: editTypeId, chainId: editChainId, reminders: editReminders, startTime: editStartTime, endTime: editEndTime }
    if (!base || base.id !== event.id || !Object.keys(eventDraftChanges(base.value, draft, event).changes).length) loadDraft(event)
    // External revisions refresh untouched drafts; local edits merge when saved.
  }, [event, selectedEventId, loadDraft])

  useEffect(() => {
    setShowTimeEdit(false)
    setNewPropName('')
  }, [selectedEventId])

  useEffect(() => {
    if (!selectedEventId || !chain) return
    const el = metroButtonRefs.current.get(selectedEventId)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    }
  }, [selectedEventId, chain?.id])

  // 自动保存
  const save = useCallback((force = false) => {
    if (loadedEventId !== selectedEventId) return
    const current = useEventStore.getState().getEvent(selectedEventId!)
    if (!current || !editName.trim()) return
    const base = baseDraft.current
    if (!base || base.id !== current.id) return
    const { changes, conflicts } = eventDraftChanges(base.value, { name: editName, properties: editProps, typeId: editTypeId, chainId: editChainId, reminders: editReminders, startTime: editStartTime, endTime: editEndTime }, current)
    if (!Object.keys(changes).length) return
    if (!(editEndTime > editStartTime)) return
    if ((conflicts.length && !force) || (changes.endTime ?? current.endTime) <= (changes.startTime ?? current.startTime)) {
      setSaveConflict(true)
      return
    }
    if (editChainId && !useEventStore.getState().eventChains.has(editChainId)) return
    useEventStore.getState().updateEvent(selectedEventId!, changes)
    const saved = useEventStore.getState().getEvent(selectedEventId!)
    if (saved) loadDraft(saved)
  }, [editName, editProps, editTypeId, editChainId, editReminders, editStartTime, editEndTime, selectedEventId, loadedEventId, loadDraft])

  useEffect(() => {
    const t = setTimeout(() => save(), 400)
    return () => clearTimeout(t)
  }, [save])

  const saveOnClose = useRef(save)
  useEffect(() => { saveOnClose.current = save }, [save])
  useEffect(() => () => saveOnClose.current(), [selectedEventId])

  if (!event) {
    return <TodoView />
  }

  const barColor = chain?.color || event.color || '#3B82F6'
  const barText = readableEventText(barColor)
  const draft = { ...event, typeId: editTypeId, properties: editProps, startTime: editStartTime, endTime: editEndTime }
  const kind = courseTaskKind(draft, allTypes)
  const completed = kind ? courseTaskCompleted(draft, kind, schedule.now) : editProps.completed === 'true'
  const invalid = !editName.trim() || !(editEndTime > editStartTime)
  const fieldCount = propFields.length + customKeys.length

  return (
    <div data-event-details className="event-inspector">
      {saveConflict && <div role="alert" className="shrink-0 border-b border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100"><p>同一字段已在其他位置修改，自动保存已暂停。请选择要保留的版本。</p><div className="mt-2 flex gap-2"><button className="workspace-button" onClick={() => loadDraft(event)}>载入最新版本</button><button className="workspace-button" onClick={() => save(true)}>保留我的修改</button></div></div>}
      {/* 顶部地铁线路图 — 事件链各事件横向排列 */}
      {chain && (() => {
        const ce = eventStore.getEventsByChain(chain.id)
        const sorted = [...ce].sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
        if (sorted.length === 0) {
          return <div className="flex-shrink-0 h-8 flex items-center px-3 text-xs" style={{ backgroundColor: barColor, color: barText }}><Link className="w-3 h-3 mr-1.5" />{chain.name} · 无事件</div>
        }
        return (
          <div ref={metroBarRef} className="flex-shrink-0 overflow-x-auto no-scrollbar" style={{ backgroundColor: barColor }}
            onWheel={(e) => {
              e.preventDefault()
              if (metroBarRef.current) {
                metroBarRef.current.scrollLeft += e.deltaY * 0.3
              }
            }}
            onMouseMove={(e) => {
              if (tooltipTimer.current) return
              tooltipTimer.current = window.setTimeout(() => {
                tooltipTimer.current = 0
                const target = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
                const btn = target?.closest('button[data-metro-id]') as HTMLElement | null
                setHoveredMetroEventId(btn?.dataset.metroId || null)
              }, 80)
            }}
            onMouseLeave={() => {
              if (tooltipTimer.current) { clearTimeout(tooltipTimer.current); tooltipTimer.current = 0 }
              setHoveredMetroEventId(null)
            }}
          >
            <div className="flex items-center min-w-full">
              {sorted.map((evt, idx) => {
                const ia = evt.id === selectedEventId
                const t = eventStore.getEventType(evt.typeId)
                const typeColor = evt.isHighlight ? '#facc15' : (t?.color || barColor)
                const altBg = ia ? 'bg-white/25' : idx % 2 === 0 ? 'bg-white/10' : 'bg-white/[0.06]'
                return (
                  <React.Fragment key={evt.id}>
                    {idx > 0 && <span className="w-px bg-white/20 self-stretch flex-shrink-0" />}
                    <button
                      data-metro-id={evt.id}
                      ref={(el) => {
                        if (el) metroButtonRefs.current.set(evt.id, el)
                        else metroButtonRefs.current.delete(evt.id)
                      }}
                      onClick={() => {
                        scrollToEventBlock(evt.id)
                        setFlashEventId(evt.id)
                        setCurrentDate(new Date(evt.startTime))
                        setSelectedEvent(evt.id)
                      }}
                      className={`flex items-center gap-1 px-2.5 py-1.5 text-[10px] whitespace-nowrap flex-shrink-0 border-l-2 transition-colors ${altBg} ${ia ? 'font-bold' : 'hover:bg-white/20'}`}
                      style={{ color: barText, borderLeftColor: typeColor }}>
                      <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 border-2 ${ia ? 'bg-white border-white' : 'border-white/50'}`} />
                      <span className="truncate max-w-[80px]">{t?.emoji} {evt.name}</span>
                    </button>
                  </React.Fragment>
                )
              })}
            </div>
          </div>
        )
      })()}
      {/* 地铁图悬停浮窗 */}
      {hoveredMetroEventId && (() => {
        const he = eventStore.events.get(hoveredMetroEventId)
        if (!he) return null
        const btnEl = metroButtonRefs.current.get(hoveredMetroEventId)
        if (!btnEl) return null
        const ht = eventStore.getEventType(he.typeId)
        const rect = btnEl.getBoundingClientRect()
        return (
          <div className="fixed z-[120] w-52 bg-white/95 dark:bg-slate-800/95 backdrop-blur-md rounded-xl shadow-overlay border border-slate-200/60 dark:border-slate-700/60 pointer-events-none"
            style={{ top: rect.bottom + 4, left: Math.max(4, rect.left) }}>
            <div className="h-1 rounded-t-lg" style={{ backgroundColor: chain?.color || '#3B82F6' }} />
            <div className="p-2 space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-sm">{ht?.emoji}</span>
                <span className="text-xs font-medium text-slate-900 dark:text-white truncate">{he.name}</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {new Date(he.startTime).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}{' '}
                {new Date(he.startTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                {' → '}
                {new Date(he.endTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
              </div>
              {he.properties?.location && (
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <MapPin className="w-3 h-3" />{he.properties.location}
                </div>
              )}
            </div>
          </div>
        )
      })()}

      <div className="inspector-fields">
        <div className="inspector-heading">
          <h2>事件详情</h2>
          <span>{saveConflict ? '自动保存已暂停' : invalid ? '修改尚未保存' : '修改自动保存'}</span>
        </div>
        <input className="inspector-title" type="text" aria-label="详情事件名称" placeholder="事件名称" required
          aria-invalid={!editName.trim()} value={editName} onChange={e => setEditName(e.target.value)} />
        {!editName.trim() && <p role="alert" className="composer-error">请输入事件名称。</p>}
        <div className="inspector-actions">
          <button aria-pressed={completed} onClick={() => setEditProps(completionProperties(draft, !completed, new Date(),
            kind === '实验课' || kind === '考试') as Record<string, string>)}>
            {completed ? <CheckCircle2 size={16} /> : <Circle size={16} />}{completed ? '已完成' : '标记完成'}
          </button>
          <button className="composer-star" aria-label={event.isHighlight ? '取消重点标记' : '标记为重点'}
            aria-pressed={event.isHighlight} onClick={() => eventStore.updateEvent(event.id, { isHighlight: !event.isHighlight })}>
            <Star size={16} fill={event.isHighlight ? 'currentColor' : 'none'} />重点
          </button>
          {displayGroup && <span className="truncate">{displayGroup.emoji} {displayGroup.name}</span>}
        </div>
        <EventTimeFields schedule={schedule} expanded={showTimeEdit} toggle={() => setShowTimeEdit(open => !open)}
          onStart={value => setEditStartTime(new Date(value))} onEnd={value => setEditEndTime(new Date(value))} />
        <label className="inspector-location">
          <MapPin size={16} /><input type="text" aria-label="详情地点" placeholder="添加地点" value={editProps.location || ''}
            onChange={e => setEditProps(p => ({ ...p, location: e.target.value }))} />
        </label>
        <div className="composer-classification">
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="inspector-type" className="composer-label">事件类型</label>
              <button className="inspector-add" aria-label="添加类型" title="添加类型" onClick={() => setIsTypeManagerOpen(true)}><Plus size={15} /></button>
            </div>
            <select id="inspector-type" value={editTypeId} onChange={e => setEditTypeId(e.target.value)}>
              {allTypes.map(t => <option key={t.id} value={t.id}>{t.emoji} {t.name}</option>)}
            </select>
          </div>
          <label><span className="composer-label">所属事件链</span>
            <select aria-label="详情所属事件链" value={editChainId} onChange={e => setEditChainId(e.target.value)}>
              <option value="">无事件链</option>{allChains.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>

        {/* 提醒 */}
        <div>
          <button onClick={() => toggleSection('reminder')} aria-expanded={!collapsedSections.has('reminder')} className="inspector-section">
            {collapsedSections.has('reminder') ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            <Bell className="w-3.5 h-3.5" />
            提醒
            {collapsedSections.has('reminder') && (
              <span className="text-[10px] text-slate-400 ml-1">
                {editReminders.filter(r => r.enabled).length > 0 ? `${editReminders.filter(r => r.enabled).length} 个` : '无'}
              </span>
            )}
          </button>
          {!collapsedSections.has('reminder') && (
            <ReminderQuickPicker reminders={editReminders} onChange={setEditReminders} />
          )}
        </div>

        {/* 属性 */}
        <div>
          <button onClick={() => toggleSection('properties')} aria-expanded={!collapsedSections.has('properties')} className="inspector-section">
            {collapsedSections.has('properties') ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            <Settings className="w-3.5 h-3.5" />
            属性
            {collapsedSections.has('properties') && (
              <span className="text-[10px] text-slate-400 ml-1">
                {fieldCount ? fieldCount + ' 项' : '添加属性'}
              </span>
            )}
          </button>
          {!collapsedSections.has('properties') && (
          <div className="p-2 bg-slate-50 dark:bg-slate-800/50 rounded-lg space-y-1.5">
            {propFields.map(({ field, icon }) => (
            <div key={field} className="flex items-center gap-1.5">
              {icon && PROP_ICON_MAP[icon] ? <>{PROP_ICON_MAP[icon]}</> :
               field === 'location' ? <MapPin className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" /> :
               field === 'teacher' || field === 'supervisor' || field === 'labTeacher' ? <User className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" /> :
               field === 'courseCode' || field === 'examForm' || field === 'labContent' ? <BookOpen className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" /> :
               <span className="w-3.5 h-3.5 flex-shrink-0 text-[10px] text-slate-400">{field[0]}</span>}
              <span className="inspector-key">{FIELD_LABELS[field] || field}</span>
              <input type="text" aria-label={FIELD_LABELS[field] || field} value={editProps[field] || ''} onChange={e => setEditProps(p => ({ ...p, [field]: e.target.value }))}
                placeholder={FIELD_LABELS[field] || field}
                className="flex-1 text-sm text-slate-700 dark:text-slate-300 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-accent-500 focus:outline-none pb-0.5 transition-colors" />
            </div>
          ))}
          {/* 额外自定义属性 — 过滤掉已映射的类型属性键 */}
          {customKeys.map(k => (
            <div key={k} className="flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 flex-shrink-0 text-[10px] text-slate-400 flex items-center justify-center">+</span>
              <span className="inspector-key">{FIELD_LABELS[k] || k}</span>
              <input type="text" aria-label={FIELD_LABELS[k] || k} value={editProps[k] || ''} onChange={e => setEditProps(p => ({ ...p, [k]: e.target.value }))}
                placeholder={k}
                className="flex-1 text-sm text-slate-700 dark:text-slate-300 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-accent-500 focus:outline-none pb-0.5 transition-colors" />
              <button type="button" aria-label={`删除属性：${k}`} onClick={() => { const np = { ...editProps }; delete np[k]; setEditProps(np) }}
                className="text-slate-300 hover:text-red-400 flex-shrink-0 p-0.5">
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          {/* 添加新属性 */}
          <div className="flex items-center gap-1.5 pt-0.5">
            <span className="w-3.5 h-3.5 flex-shrink-0 text-[10px] text-blue-400 flex items-center justify-center">+</span>
            <input type="text" value={newPropName} onChange={e => setNewPropName(e.target.value)}
              aria-label="添加属性名" placeholder="输入属性名，按回车添加"
              className="flex-1 text-xs text-slate-500 dark:text-slate-400 bg-transparent border-b border-dashed border-slate-300 dark:border-slate-600 focus:border-accent-500 focus:outline-none pb-0.5 transition-colors"
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  const v = newPropName.trim()
                  if (v && isExtra(v) && !(v in editProps) && !propFields.some(p => p.field === v)) { setEditProps(p => ({ ...p, [v]: '' })); setNewPropName('') }
                  e.preventDefault()
                }
              }} />
          </div>
        </div>
          )}
        </div>

        {/* 备注 */}
        <div>
          <button onClick={() => toggleSection('notes')} aria-expanded={!collapsedSections.has('notes')} className="inspector-section">
            {collapsedSections.has('notes') ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            <Pencil className="w-3.5 h-3.5" />
            备注
          </button>
          {!collapsedSections.has('notes') && (
            <textarea aria-label="备注" value={editProps.notes || ''} onChange={e => setEditProps(p => ({ ...p, notes: e.target.value }))} placeholder="备注" rows={2}
              className="w-full text-sm text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/10 rounded-lg p-2 border border-transparent hover:border-amber-300 dark:hover:border-amber-700 focus:border-amber-500 focus:outline-none resize-none transition-colors" />
          )}
        </div>

        {/* 事件链时间线 */}
        {chain && (() => {
          const ce = eventStore.getEventsByChain(chain.id)
          const sorted = [...ce].sort((a,b)=>new Date(a.startTime).getTime()-new Date(b.startTime).getTime())
          if (sorted.length === 0) return null
          return (
          <div>
            <button onClick={() => toggleSection('timeline')} aria-expanded={!collapsedSections.has('timeline')} className="inspector-section">
              {collapsedSections.has('timeline') ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              <Link className="w-3.5 h-3.5" style={{color:chain.color}} />{chain.name} 时间线 ({sorted.length})
            </button>
            {!collapsedSections.has('timeline') && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <div className="relative pl-5 border-l-2 border-dotted ml-2" style={{ borderColor: chain.color + '60' }}>
              {sorted.map((evt, idx) => {
                const t = eventStore.getEventType(evt.typeId)
                const ia = evt.id === selectedEventId
                const isFirst = idx === 0
                const isLast = idx === sorted.length - 1
                return (
                  <button key={evt.id}
                    onClick={() => {
                      scrollToEventBlock(evt.id)
                      setFlashEventId(evt.id)
                      setCurrentDate(new Date(evt.startTime))
                      setSelectedEvent(evt.id)
                    }}
                    onDoubleClick={() => {
                      scrollToEventBlock(evt.id)
                      setFlashEventId(evt.id)
                      setCurrentDate(new Date(evt.startTime))
                      setSelectedEvent(evt.id)
                      useUIStore.getState().setIsEventPanelOpen(true)
                    }}
                    className={`relative w-full text-left py-2 ${!isLast ? 'pb-3' : ''}`}>
                    {/* 连接点 */}
                    <span className="absolute -left-[27px] top-2 w-3 h-3 rounded-full border-2 flex-shrink-0 z-10"
                      style={{ backgroundColor: ia ? chain.color : 'white', borderColor: chain.color, boxShadow: ia ? `0 0 6px ${chain.color}` : 'none' }} />
                    <div className={`rounded p-1.5 text-xs transition-colors ${ia ? 'bg-blue-50 dark:bg-blue-900/20 ring-1 ring-accent-200 dark:ring-accent-700' : 'hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm">{t?.emoji}</span>
                        <span className={`truncate flex-1 ${ia ? 'font-medium text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}`}>{evt.name}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 pl-5">
                        {new Date(evt.startTime).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}{' '}
                        {new Date(evt.startTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} - {new Date(evt.endTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
            )}
          </div>
          )
        })()}
      </div>
    </div>
  )
}
