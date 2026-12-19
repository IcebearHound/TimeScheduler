import { Calendar, Download, ListTodo, PanelLeft, PanelRight, Plus, Redo2, Search, Sparkles, Undo2 } from 'lucide-react'
import useUIStore from '../stores/uiStore'
import useEventStore from '../stores/eventStore'
import { openNewEvent, runHistory } from '../app/commands'
import AccountMenu from './AccountMenu'
import { CalendarFilter, ViewSwitch } from './CalendarToolbar'

export default function Header() {
  const leftOpen = useUIStore(s => s.isLeftSidebarOpen && !(s.isAgentOpen && s.agentDock === 'left'))
  const rightOpen = useUIStore(s => s.isRightPanelOpen || (s.isAgentOpen && s.agentDock === 'right'))
  const agentOpen = useUIStore(s => s.isAgentOpen)
  const canUndo = useEventStore(s => s.canUndo), canRedo = useEventStore(s => s.canRedo)
  return <header className="app-header">
    <div className="header-identity">
      <button className="header-icon" aria-label="分组导航" title="事件组、事件链与类型" aria-expanded={leftOpen} onClick={() => {
        const ui = useUIStore.getState()
        if (ui.isAgentOpen && ui.agentDock === 'left') ui.setIsAgentOpen(false)
        ui.setIsLeftSidebarOpen(!leftOpen)
      }}><PanelLeft size={18} /></button>
      <span className="brand-icon" aria-hidden="true"><Calendar size={19} /></span>
      <span className="brand-name">时间规划器</span>
      <ViewSwitch />
      {!rightOpen && <button className="header-icon" aria-label="展开待办与详情" title="展开待办与详情" onClick={() => useUIStore.getState().setIsRightPanelOpen(true)}><PanelRight size={18} /></button>}
    </div>
    <div className="header-lookup">
      <button aria-label="搜索日程（Ctrl+K）" className="header-search" onClick={() => useUIStore.getState().setIsSearchOpen(true)}>
        <Search size={16} aria-hidden="true" /><span className="truncate">搜索日程、课程、日期…</span><kbd>Ctrl K</kbd>
      </button>
      <CalendarFilter />
    </div>
    <div className="header-actions">
      <button className="header-primary" onClick={openNewEvent}><Plus size={17} />新建</button>
      <button className="header-action" title="导入课表" onClick={() => useUIStore.getState().setIsImportDialogOpen(true)}><Download size={16} />导入</button>
      <button className="header-action" aria-label="独立待办窗口" title="独立待办窗口" onClick={() => useUIStore.getState().setIsTodoModalOpen(true)}><ListTodo size={16} />待办</button>
      <button aria-label="日程 Agent · AI / MCP" title="日程 Agent · AI / MCP" aria-expanded={agentOpen} className="header-action" onClick={() => agentOpen ? useUIStore.getState().setIsAgentOpen(false) : useUIStore.getState().openRightPanelTab('ai')}><Sparkles size={16} />Agent</button>
      <div className="header-history" role="group" aria-label="编辑历史">
        <button className="header-icon" aria-label="撤销" title="撤销 Ctrl+Z" disabled={!canUndo} onClick={() => runHistory('undo')}><Undo2 size={17} /></button>
        <button className="header-icon" aria-label="重做" title="重做 Ctrl+Y" disabled={!canRedo} onClick={() => runHistory('redo')}><Redo2 size={17} /></button>
      </div>
      <AccountMenu />
    </div>
  </header>
}
