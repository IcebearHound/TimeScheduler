import { lazy, Suspense, useEffect, useRef } from 'react'
import { BookOpen, CheckSquare, FlaskConical, Info, Maximize2, Minimize2, PanelRightClose, Sparkles } from 'lucide-react'
import useUIStore from '../stores/uiStore'
import useLayoutStore from '../stores/layoutStore'
import { SidebarCalendar } from './DateNavigator'
import TodoView from './TodoView'
import LoadingState from './LoadingState'
import { restoreFocus } from '../utils/useFocusTrap'

const RightPanel = lazy(() => import('./RightPanel'))
const AssignmentPanel = lazy(() => import('./AssignmentPanel'))
const CourseOverviewPanel = lazy(() => import('./CourseOverviewPanel'))

export default function RightSidebar() {
  const agentOpen = useUIStore(s => s.isAgentOpen)
  const agentDock = useUIStore(s => s.agentDock)
  const tab = useUIStore(s => s.rightPanelTab)
  const expanded = useUIStore(s => s.rightPanelExpanded)
  const selected = useUIStore(s => s.selectedEventId)
  const open = useUIStore(s => s.openRightPanelTab)
  const setExpanded = useUIStore(s => s.setRightPanelExpanded)
  const isMobile = useLayoutStore(s => s.isMobile)
  const root = useRef<HTMLDivElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!expanded || isMobile) return
    const previous = document.activeElement as HTMLElement
    expandButton.current?.focus()
    const handle = (e: KeyboardEvent) => {
      if (useUIStore.getState().dialogConfig || root.current?.closest('[inert]')) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setExpanded(false) }
      if (e.key === 'Tab') {
        const items = [...(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary') || [])].filter(el => el.getClientRects().length)
        if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items[items.length - 1]?.focus() }
        if (!e.shiftKey && document.activeElement === items[items.length - 1]) { e.preventDefault(); items[0]?.focus() }
      }
    }
    window.addEventListener('keydown', handle, true)
    return () => { window.removeEventListener('keydown', handle, true); restoreFocus(previous) }
  }, [expanded, isMobile, setExpanded])
  return <div ref={root} data-right-sidebar role={expanded && !isMobile ? 'dialog' : undefined} aria-modal={expanded && !isMobile ? true : undefined} aria-label="待办与课程任务" className="sidebar-workspace">
    {!isMobile && <div className="sidebar-heading">
      <span>我的学习</span>
      <div className="flex items-center gap-1">
        {!(agentOpen && agentDock === 'right') && <button ref={expandButton} className="sidebar-panel-action" title={expanded ? '退出全屏' : '全屏放大'} aria-label={expanded ? '退出全屏' : '全屏放大'} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>}
        <button className="sidebar-panel-action" title="收起详情面板" aria-label="收起详情面板" onClick={() => { useUIStore.getState().setIsRightPanelOpen(false); if (agentDock === 'right') useUIStore.getState().setIsAgentOpen(false) }}><PanelRightClose size={17} /></button>
      </div>
    </div>}
    <div className="sidebar-nav-row">
      <nav aria-label="右边栏栏目" className="sidebar-navigation">
        <button className="sidebar-tab" aria-pressed={tab === 'todo'} onClick={() => open('todo')}><CheckSquare size={16} aria-hidden="true" />待办</button>
        <button className="sidebar-tab" aria-pressed={tab === 'assignments'} onClick={() => open('assignments')}><FlaskConical size={16} aria-hidden="true" />实验作业</button>
        <button className="sidebar-tab" aria-pressed={tab === 'overview'} onClick={() => open('overview')}><BookOpen size={16} aria-hidden="true" />课程概览</button>
        <button className="sidebar-tab" aria-pressed={agentOpen} onClick={() => open('ai')}><Sparkles size={16} aria-hidden="true" />Agent</button>
        {selected && <button className="sidebar-tab" aria-pressed={tab === 'details'} onClick={() => open('details')}><Info size={16} aria-hidden="true" />详情</button>}
      </nav>
      {isMobile && <button className="sidebar-panel-action" aria-label={expanded ? '退出全屏' : '全屏放大'} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>}
    </div>
    <div className="min-h-0 flex-1 overflow-hidden" data-agent-dock-slot="right">
      <div className="h-full" style={{ visibility: agentOpen && agentDock === 'right' && !isMobile ? 'hidden' : undefined }}>
      <Suspense fallback={<LoadingState />}>
      {tab === 'todo' && <div className="h-full overflow-y-auto">{!isMobile && !expanded && <SidebarCalendar />}<TodoView embedded /></div>}
      {tab === 'assignments' && <div className="assignment-scroll h-full overflow-y-auto p-3"><AssignmentPanel /></div>}
      {tab === 'overview' && <div className="h-full overflow-y-auto p-3"><CourseOverviewPanel /></div>}
      {tab === 'details' && <RightPanel />}
      </Suspense>
      </div>
    </div>
  </div>
}
