import { Download, Sparkles, Undo2, Redo2, PanelRightOpen, ListTodo } from 'lucide-react'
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
  return <AppPanel title="工具" onClose={close}><div className="grid grid-cols-2 gap-2.5">
    <button className="mobile-tool" onClick={() => run(() => ui.setIsImportDialogOpen(true))}><Download size={20} />导入课表</button>
    <button className="mobile-tool" aria-label="日程 Agent · AI / MCP" onClick={() => run(() => ui.openRightPanelTab('ai'))}><Sparkles size={20} />日程 Agent</button>
    <button className="mobile-tool" disabled={!canUndo} onClick={() => runHistory('undo')}><Undo2 size={20} />撤销</button>
    <button className="mobile-tool" disabled={!canRedo} onClick={() => runHistory('redo')}><Redo2 size={20} />重做</button>
    <button className="mobile-tool" onClick={() => run(() => ui.setIsTodoModalOpen(true))}><ListTodo size={20} />独立待办窗口</button>
    <button className="mobile-tool" onClick={() => run(() => ui.openRightPanelTab(selected ? 'details' : 'todo'))}><PanelRightOpen size={20} />{selected ? '事件详情与事件链' : '待办侧栏'}</button>
  </div></AppPanel>
}
