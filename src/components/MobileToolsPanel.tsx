import { BookOpen, Download, Sparkles, Undo2, Redo2, PanelRightOpen, ListTodo } from 'lucide-react'
import AppPanel from './AppPanel'
import useUIStore from '../stores/uiStore'
import useEventStore from '../stores/eventStore'
import { runHistory } from '../app/commands'

export default function MobileToolsPanel() {
  const selected = useUIStore(s => s.selectedEventId)
  const canUndo = useEventStore(s => s.canUndo), canRedo = useEventStore(s => s.canRedo)
  const ui = useUIStore.getState()
  const close = () => ui.setIsMobileToolsOpen(false)
  const run = (action: () => void) => { close(); action() }
  return <AppPanel title="工具" onClose={close}>
    <div className="mobile-tools">
      <button onClick={() => run(() => ui.setIsImportDialogOpen(true))}><Download size={19} />导入课表</button>
      <button aria-label="日程 Agent · AI / MCP" onClick={() => run(() => ui.openRightPanelTab('ai'))}><Sparkles size={19} />日程 Agent</button>
      <button aria-label="独立待办窗口" onClick={() => run(() => ui.setIsTodoModalOpen(true))}><ListTodo size={19} />独立待办</button>
      {selected
        ? <button aria-label="事件详情与事件链" onClick={() => run(() => ui.openRightPanelTab('details'))}><PanelRightOpen size={19} />事件详情</button>
        : <button onClick={() => run(() => ui.openRightPanelTab('overview'))}><BookOpen size={19} />课程概览</button>}
    </div>
    <div className="mobile-history" role="group" aria-label="编辑历史">
      <button disabled={!canUndo} onClick={() => runHistory('undo')}><Undo2 size={18} />撤销</button>
      <button disabled={!canRedo} onClick={() => runHistory('redo')}><Redo2 size={18} />重做</button>
    </div>
  </AppPanel>
}
