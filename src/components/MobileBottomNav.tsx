import { BookOpen, Layers, ListTodo, Plus, Grid2X2, type LucideIcon } from 'lucide-react'
import useUIStore from '../stores/uiStore'
import { openNewEvent } from '../app/commands'

function Destination({ icon: Icon, label, open, onOpen }: {
  icon: LucideIcon; label: string; open: boolean; onOpen: () => void
}) {
  return <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={onOpen} className="mobile-nav-item">
    <Icon size={21} aria-hidden="true" /><span>{label}</span>
  </button>
}

export default function MobileBottomNav() {
  const leftOpen = useUIStore(s => s.isLeftSidebarOpen)
  const rightTab = useUIStore(s => s.isRightPanelOpen ? s.rightPanelTab : null)
  const toolsOpen = useUIStore(s => s.isMobileToolsOpen)
  const ui = useUIStore.getState()
  return <nav className="mobile-bottom-nav" aria-label="主导航">
    <Destination icon={Layers} label="分组" open={leftOpen} onOpen={() => ui.setIsLeftSidebarOpen(true)} />
    <Destination icon={ListTodo} label="待办" open={rightTab === 'todo'} onOpen={() => ui.openRightPanelTab('todo')} />
    <button type="button" aria-haspopup="dialog" aria-label="新建事件" onClick={openNewEvent} className="mobile-create-button">
      <Plus size={22} aria-hidden="true" /><span>新建</span>
    </button>
    <Destination icon={BookOpen} label="课程" open={rightTab === 'assignments' || rightTab === 'overview'} onOpen={() => ui.openRightPanelTab('assignments')} />
    <Destination icon={Grid2X2} label="工具" open={toolsOpen} onOpen={() => ui.setIsMobileToolsOpen(true)} />
  </nav>
}
