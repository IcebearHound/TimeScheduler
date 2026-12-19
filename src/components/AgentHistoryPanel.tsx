import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, MessageSquare, MoreHorizontal, Pencil, Search, Trash2, X } from 'lucide-react'
import type { AgentThread } from '../stores/agentHistoryStore'
import { addDays, getStartOfDay } from '../utils/dateUtils'
import useDismissiblePanel from '../utils/useDismissiblePanel'

function dateGroup(stamp: string) {
  const date = new Date(stamp), today = getStartOfDay(new Date())
  return date >= today ? '今天' : date >= addDays(today, -1) ? '昨天' : date >= addDays(today, -6) ? '最近 7 天' : '更早'
}

interface Props {
  threads: AgentThread[]
  activeId: string
  onSelect: (id: string) => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export default function AgentHistoryPanel({ threads, activeId, onSelect, onRename, onDelete, onClose }: Props) {
  const [search, setSearch] = useState('')
  const [menu, setMenu] = useState<{ id: string; action: 'menu' | 'rename' | 'delete' }>()
  const [title, setTitle] = useState('')
  const root = useRef<HTMLElement>(null)
  useDismissiblePanel(root, true, () => { if (menu) setMenu(undefined); else onClose() })
  const groups = useMemo(() => {
    const result = new Map<string, AgentThread[]>()
    const query = search.trim().toLowerCase()
    for (const t of [...threads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
      if (query && ![t.title, t.draft, ...t.messages.flatMap(m =>
        [m.text, m.receipt || '', ...m.files || [], ...m.generatedFiles?.map(f => f.name) || []])].some(s => s.toLowerCase().includes(query))) continue
      const group = dateGroup(t.updatedAt)
      if (!result.has(group)) result.set(group, [])
      result.get(group)!.push(t)
    }
    return result
  }, [threads, search])
  return <section ref={root} aria-label="历史对话记录" className="agent-history-panel">
    <div className="agent-back-bar">
      <button className="agent-icon-button" aria-label="返回对话" onClick={onClose}><ArrowLeft size={17} /></button>
      <h3>历史对话</h3>
    </div>
    <div className="agent-history-search">
      <Search size={16} />
      <input aria-label="搜索历史对话" placeholder="搜索对话、草稿或文件名" value={search} onChange={e => { setSearch(e.target.value); setMenu(undefined) }} />
      {search && <button aria-label="清空对话搜索" className="agent-icon-button" onClick={() => setSearch('')}><X size={15} /></button>}
    </div>
    <div className="agent-scroll">
      {!groups.size && <div className="agent-history-empty"><MessageSquare size={26} /><p>没有找到相关对话</p><button className="agent-link" onClick={() => setSearch('')}>显示全部</button></div>}
      {[...groups].map(([name, items]) => <div key={name} className="agent-history-group">
        <h4>{name}</h4>
        {items.map(t => {
          const active = t.id === activeId
          const action = menu?.id === t.id ? menu.action : undefined
          const last = t.messages[t.messages.length - 1]
          const preview = t.draft.trim() || (last?.status === 'undone' ? '已撤销修改' : last?.receipt || last?.text) || '开始一段新对话'
          const stamp = new Date(t.updatedAt)
          return <article key={t.id} data-history-id={t.id} data-history-active={active} className="agent-history-row"
            onContextMenu={e => { e.preventDefault(); setMenu({ id: t.id, action: 'menu' }) }}>
            {action === 'rename' ? <form onSubmit={e => { e.preventDefault(); if (title.trim()) { onRename(t.id, title); setMenu(undefined) } }}>
              <input autoFocus aria-label={'重命名对话：' + t.title} className="workspace-input" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} />
              <button className="agent-icon-button" aria-label="保存对话名称" disabled={!title.trim()}><Check size={16} /></button>
              <button type="button" className="agent-icon-button" aria-label="取消重命名" onClick={() => setMenu(undefined)}><X size={16} /></button>
            </form> : <div className="agent-history-item">
              <button aria-current={active || undefined} onClick={() => onSelect(t.id)}>
                <strong className="truncate"><span className="sr-only">{active ? '继续当前对话' : '打开对话'}：</span>{t.title}</strong>
                <span className="truncate">{t.draft.trim() && <em>草稿</em>}{preview}</span>
              </button>
              <div>
                <time dateTime={t.updatedAt} title={`${stamp.toLocaleString('zh-CN')} · ${t.messages.length} 条消息`}>{name === '今天' ?
                  stamp.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) :
                  stamp.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}</time>
                <button className="agent-icon-button" aria-label={'对话操作：' + t.title} aria-expanded={!!action}
                  onClick={() => setMenu(action ? undefined : { id: t.id, action: 'menu' })}><MoreHorizontal size={16} /></button>
              </div>
            </div>}
            {action === 'menu' && <div role="menu" aria-label={'对话操作：' + t.title} className="agent-result-tools">
              <button role="menuitem" onClick={() => { setTitle(t.title); setMenu({ id: t.id, action: 'rename' }) }}><Pencil size={14} />重命名</button>
              <button role="menuitem" className="agent-negative" aria-label={'删除对话：' + t.title}
                onClick={() => setMenu({ id: t.id, action: 'delete' })}><Trash2 size={14} />删除</button>
            </div>}
            {action === 'delete' && <div className="agent-confirm-delete">
              <p>删除对话、草稿和生成的文件？已保存的日程不受影响。</p>
              <button className="agent-danger" onClick={() => { onDelete(t.id); setMenu(undefined) }}>确认删除对话</button>
              <button className="agent-secondary" onClick={() => setMenu(undefined)}>取消</button>
            </div>}
          </article>
        })}
      </div>)}
      <p className="agent-history-note">对话保存在此浏览器。切换对话或刷新后，附件需重新上传，未确认的预览需重新生成。</p>
    </div>
  </section>
}
