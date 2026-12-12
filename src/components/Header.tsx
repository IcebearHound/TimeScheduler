import { CalendarDays, ChevronDown, Download, ListTodo, PanelLeft, PanelRight, Plus, Redo2, Search, Sparkles, Undo2 } from 'lucide-react'
import useUIStore from '../stores/uiStore'
import useEventStore from '../stores/eventStore'
import { openNewEvent, runHistory } from '../app/commands'
import AccountMenu from './AccountMenu'
import useToolbarPopup from './useToolbarPopup'

export default function Header() {
  const leftOpen = useUIStore(s => s.isLeftSidebarOpen && !(s.isAgentOpen && s.agentDock === 'left'))
  const rightOpen = useUIStore(s => s.isRightPanelOpen || (s.isAgentOpen && s.agentDock === 'right'))
  const canUndo = useEventStore(s => s.canUndo), canRedo = useEventStore(s => s.canRedo)
  const tools = useToolbarPopup()
  return <header className="app-header">
    <div className="header-identity">
      <span className="brand-icon" aria-hidden="true"><CalendarDays size={21} /></span>
      <span className="brand-name">时间规划器<small lang="en">TimeScheduler</small></span>
      <button className="header-action sidebar-toggle" aria-label="分组导航" title="事件组、事件链与类型" aria-expanded={leftOpen} onClick={() => {
        const ui = useUIStore.getState()
        if (ui.isAgentOpen && ui.agentDock === 'left') ui.setIsAgentOpen(false)
        ui.setIsLeftSidebarOpen(!leftOpen)
      }}><PanelLeft size={17} />分组</button>
      {!rightOpen && <button className="header-icon" aria-label="展开待办与详情" title="展开待办与详情" onClick={() => useUIStore.getState().setIsRightPanelOpen(true)}><PanelRight size={18} /></button>}
    </div>
    <button aria-label="搜索日程（Ctrl+K）" className="header-search" onClick={() => useUIStore.getState().setIsSearchOpen(true)}><Search size={17} aria-hidden="true" /><span className="truncate">搜索日程、课程、日期</span><kbd>Ctrl K</kbd></button>
    <div className="header-actions">
      <div className="header-history" role="group" aria-label="编辑历史">
        <button className="header-icon" aria-label="撤销" title="撤销 Ctrl+Z" disabled={!canUndo} onClick={() => runHistory('undo')}><Undo2 size={17} /></button>
        <button className="header-icon" aria-label="重做" title="重做 Ctrl+Y" disabled={!canRedo} onClick={() => runHistory('redo')}><Redo2 size={17} /></button>
      </div>
      <div ref={tools.root} className="relative">
        <button className="header-action" {...tools.triggerProps}>工具<ChevronDown size={14} aria-hidden="true" /></button>
        {tools.open && <div className="toolbar-popover w-44 p-1.5">
          <button className="toolbar-entry" onClick={() => { tools.close(); useUIStore.getState().setIsImportDialogOpen(true) }}><Download size={17} />导入课表</button>
          <button className="toolbar-entry" onClick={() => { tools.close(); useUIStore.getState().setIsTodoModalOpen(true) }}><ListTodo size={17} />独立待办窗口</button>
        </div>}
      </div>
      <button aria-label="日程 Agent · AI / MCP" title="日程 Agent · AI / MCP" className="header-action agent-trigger" onClick={() => useUIStore.getState().openRightPanelTab('ai')}><Sparkles size={17} />Agent</button>
      <button className="header-primary" onClick={openNewEvent}><Plus size={18} />新建</button>
      <AccountMenu />
    </div>
  </header>
}
