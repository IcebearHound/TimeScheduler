import ModalShell from './ModalShell'
/**
 * 搜索对话框 - 支持按名称、属性、时间查找，支持事件链/组/类型
 */
import { useState, useMemo, useRef, useDeferredValue } from 'react'
import { X, Search as SearchIcon, Star, Link, FolderOpen, Tag, ArrowUpRight, CalendarDays } from 'lucide-react'
import { formatDate } from '../utils/dateUtils'
import useNow from '../utils/useNow'
import useEventStore from '../stores/eventStore'
import useEventGroupStore from '../stores/eventGroupStore'
import useUIStore from '../stores/uiStore'
import type { Event } from '../types/event'
import { navigateToChain, navigateToEvent, navigateToGroup, navigateToType } from '../utils/navigation'
import { parseTimeQuery, EN_TO_CN } from '../utils/searchParser'

interface SearchDialogProps {
  onClose: () => void
}

export default function SearchDialog({ onClose }: SearchDialogProps) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const now = useNow()
  const [limit, setLimit] = useState(20)
  const events = useEventStore(s => s.events)
  const chains = useEventStore(s => s.eventChains)
  const types = useEventStore(s => s.eventTypes)
  const groups = useEventGroupStore(s => s.groups)
  const eventStore = useEventStore.getState()

  const handleSelectEvent = (eventId: string) => {
    useUIStore.getState().setSelectedChain(undefined)
    navigateToEvent(eventId, useUIStore.getState().viewMode === 'month' ? 'week' : undefined)
    onClose()
  }

  const handleSelectChain = (chainId: string) => {
    useUIStore.getState().setSelectedChain(chainId)
    navigateToChain(chainId, 'week')
    onClose()
  }

  const handleSelectGroup = (groupId: string) => {
    useUIStore.getState().setSelectedChain(undefined)
    navigateToGroup(groupId)
    onClose()
  }

  const handleSelectType = (typeId: string) => {
    useUIStore.getState().setSelectedChain(undefined)
    navigateToType(typeId)
    onClose()
  }

  const results = useMemo(() => {
    const { text, dateFilter } = parseTimeQuery(deferredQuery.trim(), now)
    const q = text.trim().toLowerCase()

    const allEvents = Array.from(events.values())
    const allChains = Array.from(chains.values())
    const allGroups = Array.from(groups.values())
    const allTypes = Array.from(types.values())

    // 搜索事件链
    const matchedChains = q && !dateFilter
      ? allChains.filter(c =>
          c.name.toLowerCase().includes(q) ||
          (c.description || '').toLowerCase().includes(q)
        ).slice(0, 4)
      : []

    // 搜索事件组
    const matchedGroups = q && !dateFilter
      ? allGroups.filter(g =>
          g.name.toLowerCase().includes(q) ||
          (g.description || '').toLowerCase().includes(q)
        ).slice(0, 4)
      : []

    // 搜索事件类型
    const matchedTypes = q && !dateFilter
      ? allTypes.filter(t =>
          t.name.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q)
        ).slice(0, 4)
      : []

    // 搜索事件
    const matchedEvents: { event: Event; source: string }[] = []
    for (const e of allEvents) {
      if (dateFilter && !dateFilter(new Date(e.startTime))) continue
      if (!q && !dateFilter && e.endTime <= now) continue
      const chain = eventStore.getEventChain(e.chainId)
      const type = eventStore.getEventType(e.typeId)
      let source = ''
      if (e.name.toLowerCase().includes(q)) source = e.name
      else if (e.description && e.description.toLowerCase().includes(q)) source = e.description
      else if (chain && chain.name.toLowerCase().includes(q)) source = chain.name
      else if (type && type.name.toLowerCase().includes(q)) source = type.name
      else {
        for (const [k, v] of Object.entries(e.properties || {})) {
          if (v && String(v).toLowerCase().includes(q)) { source = `${EN_TO_CN[k] || k}: ${v}`; break }
        }
      }
      if (source) matchedEvents.push({ event: e, source })
    }

    // Surface the next meeting before historical repeats; older results remain reachable.
    matchedEvents.sort(({event: a}, {event: b}) => {
      const pastA = a.endTime <= now, pastB = b.endTime <= now
      if (pastA !== pastB) return pastA ? 1 : -1
      return (+a.startTime - +b.startTime) * (pastA ? -1 : 1)
    })
    return { chains: matchedChains, groups: matchedGroups, types: matchedTypes, events: matchedEvents }
  }, [deferredQuery, events, chains, types, groups, now])

  const updateQuery = (value: string) => {
    setQuery(value)
    setLimit(20)
    root.current?.querySelector('[data-search-results]')?.scrollTo(0, 0)
  }
  const hasResults = results.chains.length > 0 || results.groups.length > 0 || results.types.length > 0 || results.events.length > 0

  return (
    <ModalShell title="搜索" onClose={onClose} keepHeader className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-start justify-center pt-[14vh] z-50 animate-modal-backdrop">
      <div ref={root} className="bg-white dark:bg-slate-900 rounded-2xl shadow-modal dark:shadow-modal-dark border border-slate-200/60 dark:border-slate-700/60 max-w-lg w-full mx-4 animate-modal-panel" onClick={e => e.stopPropagation()} onKeyDown={e => {
        if (e.nativeEvent.isComposing || query !== deferredQuery) return
        const buttons = Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[data-search-results] button') || [])
        if (!buttons.length) return
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); buttons[0].click() }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
          const next = buttons[e.key === 'ArrowDown' ? (index + 1) % buttons.length : (index <= 0 ? buttons.length - 1 : index - 1)]
          next.focus(); next.scrollIntoView({ block: 'nearest' })
        }
      }}>
        <div className="flex items-center gap-3 p-4 border-b border-slate-200/60 dark:border-slate-700/60">
          <SearchIcon className="w-5 h-5 text-slate-400" />
          <input
            ref={input} type="text"
            aria-label="搜索日程"
            aria-controls="search-results"
            aria-describedby="search-keyboard-hint"
            value={query}
            onChange={(e) => updateQuery(e.target.value)}
            placeholder="搜索日程、地点、课程或日期"
            className="min-w-0 flex-1 bg-transparent text-slate-900 dark:text-white focus:outline-none text-lg"
            autoFocus
          />
          {query && <button aria-label="清空搜索" className="calendar-control" onClick={() => { updateQuery(''); input.current?.focus() }}>清空</button>}
          <button aria-label="关闭搜索" onClick={onClose} className="hidden desktop:block text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="search-quick" role="group" aria-label="快捷日期">
          {['今天', '明天', '本周', '下周'].map(day => <button key={day} aria-pressed={query === day}
            onClick={() => { updateQuery(query === day ? '' : day); input.current?.focus() }}>
            <CalendarDays size={14} aria-hidden="true" />{day}
          </button>)}
        </div>
        <div id="search-results" data-search-results className="max-h-[min(52dvh,460px)] overflow-y-auto p-2" aria-busy={query !== deferredQuery}>
          {!hasResults ? (
            <div role="status" className="p-6 text-center text-slate-500 dark:text-slate-400"><p className="font-medium">{query.trim() ? '没有找到匹配结果' : '暂无即将开始的日程'}</p><p className="mt-2 text-sm">可以输入课程名称、地点，或「下周三 09:00」。</p></div>
          ) : (
            <>
              {results.events.length > 0 && <div>
                <p className="px-3 py-1.5 text-xs font-semibold text-slate-500">{query.trim() ? `日程 · ${results.events.length} 项` : '接下来'}</p>
                {results.events.slice(0, query.trim() ? limit : 5).map(({event, source}) => {
                  const type = types.get(event.typeId)
                  const location = event.properties.location || event.properties['地点']
                  const color = event.color || chains.get(event.chainId)?.color || type?.color
                  const past = event.endTime <= now
                  const when = formatDate(event.startTime, event.startTime.getFullYear() === now.getFullYear() ? 'MM月DD日 HH:mm' : 'YYYY年MM月DD日 HH:mm')
                  return <button key={event.id} onClick={() => handleSelectEvent(event.id)} className="search-event">
                    <i style={{backgroundColor: color}} />
                    <span><strong>{event.name} {event.isHighlight && <Star className="inline fill-amber-400 text-amber-500" size={14} />}</strong>
                      <small>{when}{location && ' · ' + location}{past ? ' · 已结束' : event.startTime <= now && ' · 进行中'}</small>
                      {source !== event.name && source !== '地点: ' + location && <small>{source}</small>}
                    </span>
                    <ArrowUpRight size={16} />
                  </button>
                })}
                {query.trim() && results.events.length > limit && <button className="calendar-control w-full" onClick={() => setLimit(limit + 20)}>显示更多日程</button>}
              </div>}
                {/* 事件链 */}
                {results.chains.length > 0 && (
                  <div className="mb-2">
                    <p className="px-3 pt-2 pb-1 text-xs font-semibold text-slate-400 dark:text-slate-500">事件链</p>
                    {results.chains.map(c => (
                      <button key={c.id} onClick={() => handleSelectChain(c.id)}
                        className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors text-left rounded-lg">
                        <Link className="w-4 h-4 text-slate-400 flex-shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-slate-700 dark:text-slate-200 truncate">{c.name}</p>
                          {c.description && <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">{c.description}</p>}
                        </div>
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: c.color }} />
                      </button>
                    ))}
                  </div>
                )}

                {/* 事件组 */}
                {results.groups.length > 0 && (
                  <div className="mb-2">
                    <p className="px-3 pt-2 pb-1 text-xs font-semibold text-slate-400 dark:text-slate-500">事件组</p>
                    {results.groups.map(g => (
                      <button key={g.id} onClick={() => handleSelectGroup(g.id)}
                        className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors text-left rounded-lg">
                        <FolderOpen className="w-4 h-4 text-slate-400 flex-shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-slate-700 dark:text-slate-200 truncate">{g.emoji} {g.name}</p>
                          {g.description && <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">{g.description}</p>}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* 事件类型 */}
                {results.types.length > 0 && (
                  <div className="mb-2">
                    <p className="px-3 pt-2 pb-1 text-xs font-semibold text-slate-400 dark:text-slate-500">事件类型</p>
                    {results.types.map(t => (
                      <button key={t.id} onClick={() => handleSelectType(t.id)}
                        className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors text-left rounded-lg">
                        <Tag className="w-4 h-4 text-slate-400 flex-shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-slate-700 dark:text-slate-200 truncate">{t.emoji} {t.name}</p>
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">分类: {t.category}</p>
                        </div>
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: t.color }} />
                      </button>
                    ))}
                  </div>
                )}

            </>
          )}
        </div>

        <div className="border-t border-slate-200/60 dark:border-slate-700/60 p-3">
          <div id="search-keyboard-hint" className="text-xs text-slate-500 dark:text-slate-400 text-center">
            <span className="hidden desktop:inline">↑↓ 选择 · Enter 打开 · Esc 关闭</span>
            <span className="desktop:hidden">试试「下周三」或「明天 09:00」</span>
          </div>
        </div>
      </div>
    </ModalShell>
  )
}
