import { lazy, Suspense } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import useLayoutStore from '../stores/layoutStore'
import useUIStore from '../stores/uiStore'
import Header from '../components/Header'
import MobileHeader from '../components/MobileHeader'
import MobileBottomNav from '../components/MobileBottomNav'
import CalendarToolbar from '../components/CalendarToolbar'
import WorkspaceOverview from '../components/WorkspaceOverview'
import CalendarEmptyState from '../components/CalendarEmptyState'
import TimeTable from '../components/TimeTable'
import RightSidebar from '../components/RightSidebar'
import MobileSheet from '../components/MobileSheet'
import SidebarResizeHandle, { useSidebarWidth } from '../components/SidebarResizeHandle'
import StorageNotice from '../components/StorageNotice'
import LoadingState from '../components/LoadingState'

const LeftSidebar = lazy(() => import('../components/LeftSidebar'))
const groupPanel = <Suspense fallback={<LoadingState />}><LeftSidebar /></Suspense>
const mobilePanelTitles = { todo: '待办事项', assignments: '课程任务', overview: '课程概览', details: '事件详情', ai: '日程 Agent' }

function WorkspaceSidebars({ children }: { children: ReactNode }) {
  const mobile = useLayoutStore(s => s.isMobile)
  const leftOpen = useUIStore(s => s.isLeftSidebarOpen)
  const rightOpen = useUIStore(s => s.isRightPanelOpen)
  const expanded = useUIStore(s => s.rightPanelExpanded)
  const rightTab = useUIStore(s => s.rightPanelTab)
  const dock = useUIStore(s => s.isAgentOpen ? s.agentDock : null)
  const closeLeft = useUIStore(s => s.setIsLeftSidebarOpen)
  const closeRight = useUIStore(s => s.setIsRightPanelOpen)
  const expand = useUIStore(s => s.setRightPanelExpanded)
  const left = useSidebarWidth('left', 260)
  const right = useSidebarWidth('right', 344)
  const showLeft = leftOpen || dock === 'left'
  const showRight = rightOpen || dock === 'right'
  const fullScreen = expanded && rightOpen && dock !== 'right'

  if (mobile) return <>
    {children}
    {leftOpen && <MobileSheet title="分组导航" closeLabel="收起分组面板" onClose={() => closeLeft(false)} fill>
      <div className="mobile-detail-content">{groupPanel}</div>
    </MobileSheet>}
    {rightOpen && <MobileSheet title={mobilePanelTitles[rightTab]} closeLabel="收起详情面板" onClose={() => closeRight(false)} expanded={expanded} horizontalScroll={rightTab === 'todo' || rightTab === 'assignments'} onEscape={expanded ? () => expand(false) : undefined} fill>
      <div className="mobile-detail-content"><RightSidebar /></div>
    </MobileSheet>}
  </>

  return <>
    <aside aria-label="分组导航" className={`app-left-panel ${showLeft ? 'is-open' : 'is-closed'} ${dock === 'left' ? 'has-docked-agent' : ''}`} style={{ '--sidebar-width': `${left.width}px` } as CSSProperties}>
      <div className="h-full" data-agent-dock-slot="left">
        {leftOpen && <div className="h-full" hidden={dock === 'left'}>{groupPanel}</div>}
      </div>
      {showLeft && <SidebarResizeHandle side="left" width={left.width} onResize={left.resize} />}
    </aside>
    {children}
    {fullScreen && <button data-dismiss-layer aria-label="退出全屏空白区域" className="fixed inset-0 z-40 bg-slate-950/40" onClick={() => expand(false)} />}
    <aside aria-label="待办与课程任务" className={`app-right-panel ${showRight ? 'is-open' : 'is-closed'} ${fullScreen ? 'is-expanded' : ''} ${dock === 'right' ? 'has-docked-agent' : ''}`} style={{ '--sidebar-width': `${right.width}px` } as CSSProperties}>
      {showRight && <RightSidebar />}
      {showRight && !fullScreen && <SidebarResizeHandle side="right" width={right.width} onResize={right.resize} />}
    </aside>
  </>
}

export default function PlannerWorkspace() {
  const mobile = useLayoutStore(s => s.isMobile)
  return <>
    <a className="skip-link" href="#calendar-main">跳到日历</a>
    {mobile ? <MobileHeader /> : <Header />}
    <StorageNotice />
    <div className="app-main flex flex-1 overflow-hidden">
      <WorkspaceSidebars>
        <main id="calendar-main" tabIndex={-1} aria-label="日历工作台" className="calendar-container min-w-0 flex-1 flex flex-col outline-none">
          <h1 className="sr-only">日程工作台</h1>
          {!mobile && <div className="calendar-workspace-header"><CalendarToolbar /></div>}
          <CalendarEmptyState />
          <TimeTable />
          <WorkspaceOverview />
        </main>
      </WorkspaceSidebars>
    </div>
    {mobile && <MobileBottomNav />}
  </>
}
