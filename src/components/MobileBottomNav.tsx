import { BookOpen, FolderKanban, ListTodo, Plus, Grid2X2 } from 'lucide-react'
import useUIStore from '../stores/uiStore'
import { openNewEvent } from '../app/commands'

export default function MobileBottomNav() {
  const leftOpen = useUIStore(s => s.isLeftSidebarOpen)
  const rightTab = useUIStore(s => s.isRightPanelOpen ? s.rightPanelTab : null)
  const toolsOpen = useUIStore(s => s.isMobileToolsOpen)
  return <nav className="mobile-bottom-nav" aria-label="主导航">
    <button aria-pressed={leftOpen} onClick={() => useUIStore.getState().setIsLeftSidebarOpen(!leftOpen)} className="mobile-nav-item"><FolderKanban size={20} /><span>分组</span></button>
    <button aria-pressed={rightTab === 'todo'} onClick={() => useUIStore.getState().openRightPanelTab('todo')} className="mobile-nav-item"><ListTodo size={20} /><span>待办</span></button>
    <button aria-label="新建事件" onClick={openNewEvent} className="mobile-create-button"><Plus size={24} /></button>
    <button aria-pressed={rightTab === 'assignments' || rightTab === 'overview'} onClick={() => useUIStore.getState().openRightPanelTab('assignments')} className="mobile-nav-item"><BookOpen size={20} /><span>课程</span></button>
    <button aria-pressed={toolsOpen} onClick={() => useUIStore.getState().setIsMobileToolsOpen(true)} className="mobile-nav-item"><Grid2X2 size={20} /><span>工具</span></button>
  </nav>
}
