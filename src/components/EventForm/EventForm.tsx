/**
 * 事件编辑表单 - duration时间选择、优雅重点标记、按类型自定义属性
 */
import React, { useState, useRef, useMemo } from 'react'
import { Plus, Star, ChevronDown, Settings, MapPin, User, BookOpen, Clock, Bell, Flag, Home, Award, Heart, Zap, Smile, Pin, Hash, Paperclip, Eye, Music, Gift, Coffee } from 'lucide-react'
import useEventStore from '../../stores/eventStore'
import useEventGroupStore from '../../stores/eventGroupStore'
import useUIStore from '../../stores/uiStore'
import ReminderSelector from './ReminderSelector'
import { createPortal } from 'react-dom'
import { Reminder, EventProperty } from '../../types/event'

const CN_TO_EN: Record<string, string> = {
  '地点': 'location', '授课老师': 'teacher', '课序号': 'courseCode',
  '考试形式': 'examForm', '监考老师': 'supervisor',
  '实验指导老师': 'labTeacher', '实验内容': 'labContent',
}

const CUSTOM_PROP_ICONS = [
  { key: 'pin', icon: <Pin className="w-3.5 h-3.5 text-slate-400" />, label: '图钉' },
  { key: 'map', icon: <MapPin className="w-3.5 h-3.5 text-slate-400" />, label: '地点' },
  { key: 'user', icon: <User className="w-3.5 h-3.5 text-slate-400" />, label: '人员' },
  { key: 'book', icon: <BookOpen className="w-3.5 h-3.5 text-slate-400" />, label: '书本' },
  { key: 'clock', icon: <Clock className="w-3.5 h-3.5 text-slate-400" />, label: '时间' },
  { key: 'bell', icon: <Bell className="w-3.5 h-3.5 text-slate-400" />, label: '提醒' },
  { key: 'flag', icon: <Flag className="w-3.5 h-3.5 text-slate-400" />, label: '标记' },
  { key: 'home', icon: <Home className="w-3.5 h-3.5 text-slate-400" />, label: '地点' },
  { key: 'star', icon: <Star className="w-3.5 h-3.5 text-slate-400" />, label: '星标' },
  { key: 'award', icon: <Award className="w-3.5 h-3.5 text-slate-400" />, label: '奖项' },
  { key: 'heart', icon: <Heart className="w-3.5 h-3.5 text-slate-400" />, label: '重要' },
  { key: 'zap', icon: <Zap className="w-3.5 h-3.5 text-slate-400" />, label: '快速' },
  { key: 'smile', icon: <Smile className="w-3.5 h-3.5 text-slate-400" />, label: '表情' },
  { key: 'hash', icon: <Hash className="w-3.5 h-3.5 text-slate-400" />, label: '编号' },
  { key: 'clip', icon: <Paperclip className="w-3.5 h-3.5 text-slate-400" />, label: '附件' },
  { key: 'eye', icon: <Eye className="w-3.5 h-3.5 text-slate-400" />, label: '查看' },
  { key: 'music', icon: <Music className="w-3.5 h-3.5 text-slate-400" />, label: '音乐' },
  { key: 'gift', icon: <Gift className="w-3.5 h-3.5 text-slate-400" />, label: '礼物' },
  { key: 'coffee', icon: <Coffee className="w-3.5 h-3.5 text-slate-400" />, label: '咖啡' },
]
import EventChainModal from '../EventChainModal'
import EventTimeFields from './EventTimeFields'
import { showEventOverlaps } from '../../app/commands'
import { eventDraft, eventDraftChanges, isCompletionField } from '../../utils/eventDraft'
import { generateId } from '../../utils/idGenerator'
import { quickEntry } from '../../utils/quickEntry'
import { useEventSchedule, toLocalDT } from './useEventSchedule'
import { calendarRange } from '../../utils/calendarView'
import { scrollToEventBlock } from '../../utils/scrollTarget'
import { formatDate } from '../../utils/dateUtils'
import usePersistenceStore from '../../stores/persistenceStore'
import { dialogAlert } from '../../utils/dialog'

interface EventFormProps {
  eventId?: string; chainId?: string; onClose: () => void
  defaultStart?: Date; defaultEnd?: Date
}

export default function EventForm({ eventId, chainId, onClose, defaultStart, defaultEnd }: EventFormProps) {
  const eventStore = useEventStore.getState()
  const chains = useEventStore(s => s.eventChains)
  const nameInput = useRef<HTMLInputElement>(null)
  const [nameError, setNameError] = useState(false)
  const eventTypes = eventStore.getAllEventTypes()

  // 加载编辑模式的事件数据
  const [editEvent] = useState(() => eventId ? eventStore.getEvent(eventId) : undefined)
  const startDefault = defaultStart ? toLocalDT(defaultStart) : (editEvent ? toLocalDT(new Date(editEvent.startTime)) : toLocalDT(new Date()))
  const endDefault = defaultEnd ? toLocalDT(defaultEnd) : (editEvent ? toLocalDT(new Date(editEvent.endTime)) : toLocalDT(new Date(Date.now() + 2 * 3600000)))

  const [name, setName] = useState(editEvent?.name || '')
  const [startTime, setStartTime] = useState(startDefault)
  const [endTime, setEndTime] = useState(endDefault)
  const schedule = useEventSchedule(startTime, endTime, eventId)
  const { duration, overlaps, now } = schedule
  const [chainIdState, setChainIdState] = useState(editEvent?.chainId || chainId || '')
  const [typeId, setTypeId] = useState(editEvent?.typeId || (eventTypes.some(type => type.id === 'type-course') ? 'type-course' : eventTypes[0]?.id || ''))
  const [isHighlight, setIsHighlight] = useState(editEvent?.isHighlight || false)
  const [reminders, setReminders] = useState<Reminder[]>(editEvent?.reminders || [])
  const [showExtraProps, setShowExtraProps] = useState(false)
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [customPropIcon, setCustomPropIcon] = useState('pin')
  const [customPropIcons, setCustomPropIcons] = useState<Record<string, string>>({})
  const [editingCustomPropIcon, setEditingCustomPropIcon] = useState<string | null>(null)
  const [showTimePicker, setShowTimePicker] = useState(false)
  const [properties, setProperties] = useState<EventProperty>(() => editEvent ? eventDraft(editEvent).properties : {})
  const suggestion = useMemo(() => !editEvent ? quickEntry(name, new Date(startTime), now, duration) : undefined,
    [name, startTime, now, duration, editEvent])
  const [showChainModal, setShowChainModal] = useState(false)
  const [chainModalKey, setChainModalKey] = useState(0)

  // 根据图标key渲染图标组件
  const renderIcon = (key: string) => {
    const item = CUSTOM_PROP_ICONS.find(ic => ic.key === key)
    return item ? item.icon : <Pin className="w-3.5 h-3.5 text-slate-400" />
  }
  const typeFields = eventStore.getEventType(typeId)?.propertyFields || []
  const allFields = typeFields.map(field => {
    const name = typeof field === 'string' ? field : field.name
    return { name, storeKey: CN_TO_EN[name] || name, isCustom: false }
  })
  for (const key of Object.keys(properties)) {
    if (isCompletionField(key) || allFields.some(f => f.storeKey === key)) continue
    const name = Object.entries(CN_TO_EN).find(([, value]) => value === key)?.[0] || (key === 'notes' ? '备注' : key)
    allFields.push({ name, storeKey: key, isCustom: true })
  }

  const handleOpenChainModal = () => { setChainModalKey(k => k + 1); setShowChainModal(true) }
  const handleChainCreated = (newChainId: string) => {
    setChainIdState(newChainId)
    const gid = useEventGroupStore.getState().ensureActiveGroup()
    useEventGroupStore.getState().addEventChainToGroup(gid, newChainId)
    setShowChainModal(false)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) { setNameError(true); nameInput.current?.focus(); return }
    if (!(duration > 0)) { setShowTimePicker(true); return }
    const value = {
      name: name.trim(), typeId, chainId: chainIdState, properties, reminders,
      startTime: editEvent && startTime === startDefault ? editEvent.startTime : new Date(startTime),
      endTime: editEvent && endTime === endDefault ? editEvent.endTime : new Date(endTime),
    }
    let id = eventId
    if (id) {
      const latest = eventStore.getEvent(id)
      if (!latest || !editEvent) { dialogAlert('这项日程已被移除，请关闭编辑器。'); return }
      const { changes, conflicts } = eventDraftChanges(eventDraft(editEvent), value, latest)
      if (conflicts.length || (changes.endTime || latest.endTime) <= (changes.startTime || latest.startTime)) {
        dialogAlert('其他位置也修改了这项日程。请复制需要保留的内容，再重新打开最新版本。', '日程已更新'); return
      }
      if (Object.keys(changes).length || isHighlight !== editEvent.isHighlight)
        eventStore.updateEvent(id, { ...changes, ...(isHighlight !== editEvent.isHighlight ? { isHighlight } : {}) })
    } else {
      const groupId = useEventGroupStore.getState().ensureActiveGroup()
      id = eventStore.addEvent({ ...value, isHighlight, priority: 0 }, { groupId }).id
    }
    if (!Object.keys(usePersistenceStore.getState().issues).length) {
      const savedId = id
      useUIStore.getState().addToast(eventId ? '已更新日程' : '已创建日程', overlaps.length ? '调整优先级' : undefined,
        overlaps.length ? () => showEventOverlaps(savedId) : undefined, [{ type: 'event', id: savedId, name: value.name }])
    }
    onClose()
    if (!eventId || startTime !== startDefault) {
      const ui = useUIStore.getState()
      const [from, until] = calendarRange(ui.currentDate, ui.viewMode, ui.calendarDayCount)
      if (value.startTime < from || value.startTime >= until) ui.setCurrentDate(value.startTime)
      if (ui.viewMode !== 'month') scrollToEventBlock(id)
      ui.setFlashEventId(id)
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="composer-form" noValidate>
        <div className="composer-body">
          <div className="composer-title-row">
            <label className="composer-label" htmlFor="composer-name">事件名称</label>
            <button type="button" aria-pressed={isHighlight} title="重点事件" className="composer-star" onClick={() => {
              setIsHighlight(!isHighlight)
              if (!isHighlight && !reminders.length) {
                const defaults = chains.get(chainIdState)?.defaultReminders
                setReminders(defaults?.length ? defaults.map(r => ({ ...r, id: generateId('reminder'), notified: false })) :
                  (['1d', '2h', '30min'] as const).map(time => ({ id: generateId('reminder'), time, enabled: true, notified: false })))
              }
            }}><Star size={15} fill={isHighlight ? 'currentColor' : 'none'} />重点</button>
            <input ref={nameInput} id="composer-name" autoFocus required maxLength={200} value={name} placeholder="事件名称 *"
              aria-invalid={nameError || undefined} aria-describedby={nameError ? 'composer-name-error' : undefined}
              onChange={e => { setName(e.target.value); setNameError(false) }} />
            {suggestion ? <button className="composer-parse" type="button" onClick={() => {
              setName(suggestion.name)
              setStartTime(toLocalDT(suggestion.start))
              setEndTime(toLocalDT(suggestion.end))
              if (suggestion.location) setProperties(p => ({ ...p, location: suggestion.location }))
              nameInput.current?.focus()
            }}>
              <Clock size={15} />
              <span>{formatDate(suggestion.start, 'MM月DD日 HH:mm')} – {formatDate(suggestion.end, +suggestion.end - +suggestion.start >= 86400000 || suggestion.start.getDate() !== suggestion.end.getDate() ? 'MM月DD日 HH:mm' : 'HH:mm')}{suggestion.location && ' · ' + suggestion.location}</span>
              <b>应用</b>
            </button> : !editEvent && !name && !nameError && <p className="composer-hint">试试输入「明天 14:00–16:00 自习 @图书馆」</p>}
            {nameError && <span id="composer-name-error" className="composer-error" role="alert">请输入事件名称。</span>}
          </div>
          <EventTimeFields schedule={schedule} expanded={showTimePicker} toggle={() => setShowTimePicker(!showTimePicker)}
            onStart={setStartTime} onEnd={setEndTime} />
          <div className="composer-classification">
            <label><span className="composer-label">事件类型</span><select aria-label="事件类型" value={typeId} onChange={e => setTypeId(e.target.value)}>
              {eventTypes.map(t => <option key={t.id} value={t.id}>{t.emoji} {t.name}</option>)}
            </select></label>
            <div><label className="composer-label" htmlFor="composer-chain">所属事件链</label><div className="flex gap-1.5">
              <select id="composer-chain" value={chainIdState} onChange={e => setChainIdState(e.target.value)}>
                <option value="">无事件链</option>
                {Array.from(chains.values(), c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button type="button" className="composer-add" onClick={handleOpenChainModal} title="新建事件链"><Plus size={16} /></button>
            </div></div>
          </div>
        {/* 属性 — 可折叠 */}
        <div className="border border-slate-200 dark:border-slate-600 rounded-lg overflow-hidden">
          <button type="button" aria-expanded={showExtraProps} onClick={() => setShowExtraProps(!showExtraProps)}
            className="flex items-center gap-2 w-full px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors">
            <Settings className="w-4 h-4 text-slate-400" />
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">属性</span>
            {!showExtraProps && <span className="ml-auto max-w-[62%] truncate text-xs text-slate-500">{properties.location || (allFields.length ? `${allFields.length} 项` : '添加详情')}</span>}
            <ChevronDown className={`w-4 h-4 text-slate-400 ml-auto transition-transform ${showExtraProps ? '' : '-rotate-90'}`} />
          </button>
          {showExtraProps && (
          <div className="px-3 pb-3 space-y-2">
            {/* 类型属性 + 自定义属性统一 grid */}
            {allFields.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {allFields.map(({ name, storeKey, isCustom }) => (
                    <div key={name}>
                      <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1 flex items-center gap-1">
                        {isCustom ? (
                          <button type="button" onClick={(e) => { e.preventDefault(); setEditingCustomPropIcon(name); setShowEmojiPicker(true) }}
                            className="hover:scale-110 transition-transform cursor-pointer" aria-label={`更换${name}图标`} title="点击更换图标">
                            {renderIcon(customPropIcons[name])}
                          </button>
                        ) : (
                          renderIcon(customPropIcons[name])
                        )}
                        {name}
                      </label>
                      <div className="flex items-center gap-1">
                        <input type="text" value={properties[storeKey] || ''} onChange={e => setProperties(p => ({ ...p, [storeKey]: e.target.value }))}
                          aria-label={name} className="min-w-0 flex-1 px-2 py-1 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-accent-500/40 focus:border-accent-500" placeholder={name} />
                        {isCustom && (
                          <button type="button" onClick={() => { const np = { ...properties }; delete np[storeKey]; setProperties(np) }}
                            aria-label={`删除属性：${name}`} className="text-slate-400 hover:text-red-500 flex-shrink-0">&times;</button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

            {/* 添加自定义属性 */}
            <div className="flex gap-1 pt-1 border-t border-slate-200 dark:border-slate-600">
              <div className="relative">
                <button type="button" onClick={() => { if (!editingCustomPropIcon) setShowEmojiPicker(!showEmojiPicker); else { setShowEmojiPicker(true) } }}
                  className={`w-7 h-7 border border-dashed rounded bg-transparent flex items-center justify-center ${
                    editingCustomPropIcon ? 'border-accent-400 bg-accent-50 dark:bg-accent-900/20' : 'border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`} title={editingCustomPropIcon ? `正在更换「${editingCustomPropIcon}」的图标` : '选择新属性图标'}>
                  {renderIcon(editingCustomPropIcon ? (customPropIcons[editingCustomPropIcon] || 'pin') : customPropIcon)}
                </button>
                {showEmojiPicker && (
                  <div className="absolute bottom-full left-0 mb-1 p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-overlay z-50 w-64">
                    {editingCustomPropIcon && (
                      <div className="text-[10px] text-accent-600 dark:text-accent-400 px-1 pb-1 mb-1 border-b border-slate-100 dark:border-slate-700">
                        更换「{editingCustomPropIcon}」的图标
                        <button type="button" onClick={() => { setEditingCustomPropIcon(null); setShowEmojiPicker(false) }}
                          className="ml-2 text-slate-400 hover:text-red-500">&times; 取消</button>
                      </div>
                    )}
                    <div className="grid grid-cols-7 gap-1">
                      {CUSTOM_PROP_ICONS.map(ic => (
                        <button key={ic.key} type="button" onClick={() => {
                          if (editingCustomPropIcon) { setCustomPropIcons(p => ({ ...p, [editingCustomPropIcon]: ic.key })); setEditingCustomPropIcon(null) }
                          else setCustomPropIcon(ic.key)
                          setShowEmojiPicker(false)
                        }} className={`w-7 h-7 hover:bg-slate-100 dark:hover:bg-slate-700 rounded flex items-center justify-center ${
                          editingCustomPropIcon && customPropIcons[editingCustomPropIcon] === ic.key ? 'bg-accent-100 dark:bg-accent-900/30 ring-1 ring-accent-400' : ''
                        }`} title={ic.label}>{ic.icon}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <input type="text" placeholder="添加自定义属性名..."
                className="flex-1 px-2 py-1 text-xs border border-dashed border-slate-300 dark:border-slate-600 rounded bg-transparent text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-accent-500/40 focus:border-accent-500"
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    const v = (e.target as HTMLInputElement).value.trim()
                    if (v && !isCompletionField(v) && !(v in properties) && !allFields.some(field => field.name === v || field.storeKey === v)) { setProperties(p => ({ ...p, [v]: '' })); setCustomPropIcons(p => ({ ...p, [v]: customPropIcon })); (e.target as HTMLInputElement).value = '' }
                    e.preventDefault()
                  }
                }} />
            </div>
          </div>
          )}
        </div>

        <ReminderSelector reminders={reminders} onChange={setReminders} />

        </div>
        <div className="composer-footer">
          <button type="button" onClick={onClose}>取消</button>
          <button type="submit">{eventId ? '保存更改' : '创建事件'}</button>
        </div>
      </form>

      {showChainModal && createPortal(<EventChainModal key={chainModalKey} mode="create" onClose={() => setShowChainModal(false)} onCreated={handleChainCreated} />, document.body)}
    </>
  )
}
