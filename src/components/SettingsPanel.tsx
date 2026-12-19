import RestoreBackupButton from './RestoreBackupButton'
import CalendarSyncSettings from './CalendarSyncSettings'
import AppPanel from './AppPanel'
import useLayoutStore, { LayoutMode } from '../stores/layoutStore'
import useUIStore from '../stores/uiStore'
import useEventStore from '../stores/eventStore'
import { captureArchive, installArchive } from '../integrations/archive'
import { dialogConfirm, dialogAlert } from '../utils/dialog'
import { downloadJSON } from '../utils/download'
import usePersistenceStore from '../stores/persistenceStore'
import useAccountDialogStore from '../stores/accountDialogStore'
import useCloudSyncStore from '../stores/cloudSyncStore'
import { Cloud, ChevronRight } from 'lucide-react'

export default function SettingsPanel() {
  const ui = useUIStore(), layout = useLayoutStore()
  const close = () => ui.setIsSettingsOpen(false)
  const issues = usePersistenceStore(s => s.issues)
  const sync = useCloudSyncStore()
  const backup = async () => {
    try { downloadJSON(captureArchive(), '时间规划器完整备份.json'); ui.addToast('完整备份已导出') }
    catch (error) { await dialogAlert(error instanceof Error ? error.message : '无法导出备份，请先导出原始数据') }
  }
  return <AppPanel title="设置" onClose={close}>
    <div className="space-y-6">
      <section className="settings-section"><h3 className="font-semibold mb-2">日历与显示</h3><p className="text-xs text-slate-500 mb-4">为这台设备设置舒适的工作方式。</p>
      <fieldset><legend className="mb-2 font-semibold">界面布局</legend><div className="grid grid-cols-3 gap-2">
        {([['auto', '自动适配'], ['mobile', '手机版'], ['desktop', '桌面版']] as [LayoutMode, string][]).map(([mode, label]) => <button key={mode} aria-pressed={layout.mode === mode} className={`workspace-button min-h-11 ${layout.mode === mode ? 'primary' : ''}`} onClick={() => layout.setMode(mode)}>{label}</button>)}
      </div><p className="mt-2 text-xs text-slate-500">当前为{layout.isMobile ? '手机版' : '桌面版'}，此设备会记住你的选择。小屏使用桌面版时可横向滚动。</p></fieldset>
      <fieldset><legend className="mb-2 font-semibold">主题</legend><div className="grid grid-cols-3 gap-2">{(['light', 'dark', 'system'] as const).map((mode, i) => <button key={mode} aria-pressed={ui.themeMode === mode} className={`workspace-button min-h-11 ${ui.themeMode === mode ? 'primary' : ''}`} onClick={() => ui.setThemeMode(mode)}>{['浅色', '深色', '跟随系统'][i]}</button>)}</div></fieldset>
      <label className="flex min-h-11 items-center justify-between gap-3"><span>显示事件组图标</span><input type="checkbox" checked={ui.showGroupEmoji} onChange={e => ui.setShowGroupEmoji(e.target.checked)} /></label>
      </section>
      <section className="settings-section"><h3 className="font-semibold mb-3">同步与订阅</h3>
        <button className="flex w-full items-center gap-3 rounded-xl border border-[var(--workspace-line)] p-3 text-left hover:bg-[var(--workspace-muted)]"
          onClick={() => { close(); useAccountDialogStore.getState().open(sync.provider) }}>
          <Cloud className="shrink-0 text-[var(--workspace-accent-text)]" size={20} />
          <span className="min-w-0 flex-1"><span className="block font-semibold">云同步</span>
            <span className="block text-sm text-[var(--workspace-secondary)]">{sync.login ? `${sync.login} · ${sync.message}` : '在手机和电脑之间同步日程'}</span></span>
          <ChevronRight size={16} />
        </button>
        <CalendarSyncSettings />
      </section>
      <section><h3 className="mb-2 font-semibold">管理与帮助</h3><div className="grid grid-cols-2 gap-2"><button className="workspace-button min-h-11" onClick={() => { close(); ui.setIsTypeManagerOpen(true) }}>事件类型管理</button><button className="workspace-button min-h-11" onClick={() => { close(); ui.setIsWelcomeGuideOpen(true) }}>功能导览</button></div></section>
      <section><h3 className="mb-2 font-semibold">数据备份</h3><div className="grid grid-cols-2 gap-2"><button className="workspace-button min-h-11" onClick={backup}>导出全部数据</button><RestoreBackupButton className="workspace-button min-h-11" /></div>
        <p className="mt-2 text-xs text-slate-500">包含日程、事件链、分组和学期日期。登录令牌不会导出。</p>
        {Object.keys(issues).length > 0 && <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"><p>存档需要处理。先导出原始数据留存，再恢复有效的完整备份；存储空间不足时，也可释放空间后重试保存。</p><button className="workspace-button mt-2" onClick={async () => { try { downloadJSON({ eventStore: localStorage.getItem('eventStore'), eventGroupStore: localStorage.getItem('eventGroupStore') }, '时间规划器原始数据.json') } catch { await dialogAlert('浏览器禁止读取存储，请先导出当前页面的完整备份。') } }}>导出原始数据</button></div>}
      </section>
      <section className="settings-section"><h3 className="font-semibold mb-2">浏览器提醒</h3><p className="text-xs text-slate-500 mb-3">页面保持打开时可发送事件提醒。系统通知需获得浏览器许可。</p><button className="workspace-button min-h-11" onClick={() => { close(); ui.setIsNotificationPromptOpen(true) }}>设置通知权限</button></section>
      <button className="workspace-button min-h-11 w-full text-red-600" onClick={async () => {
        if (await dialogConfirm('确定清除所有日程？已登录时删除也会同步到云端，请先导出备份。', '清除数据', 'danger')) {
          try { installArchive({ ...captureArchive(), events: [], eventChains: [], groups: [], groupOrder: [], activeGroupId: '' }, '清除全部日程'); close(); ui.addToast('已清除日程，可以撤销', '撤销', () => useEventStore.getState().undo()) }
          catch (error) { await dialogAlert(error instanceof Error ? error.message : '清除失败，日程未修改') }
        }
      }}>清除全部日程</button>
      {import.meta.env.DEV && <label className="flex min-h-11 items-center justify-between">调试面板<input type="checkbox" checked={ui.showDebugPanel} onChange={e => ui.setShowDebugPanel(e.target.checked)} /></label>}
    </div>
  </AppPanel>
}
