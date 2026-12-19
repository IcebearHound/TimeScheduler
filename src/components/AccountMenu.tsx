import { ChevronDown, Settings, User } from 'lucide-react'
import useCloudSyncStore from '../stores/cloudSyncStore'
import useUIStore from '../stores/uiStore'
import AccountMenuEntries from './AccountMenuEntries'
import useToolbarPopup from './useToolbarPopup'

export default function AccountMenu({ mobile = false }: { mobile?: boolean }) {
  const login = useCloudSyncStore(s => s.login)
  const message = useCloudSyncStore(s => s.message) || '日程仅保存在此设备'
  const popup = useToolbarPopup()
  return <div ref={popup.root} className="relative">
    <button aria-label="用户" title="账号与设置" className={mobile ? 'mobile-icon-button' : 'header-account'} {...popup.triggerProps}>
      <span className="account-avatar"><User size={16} aria-hidden="true" /></span>
      {!mobile && <><span className="max-w-24 truncate">{login || '用户'}</span><ChevronDown size={14} aria-hidden="true" /></>}
    </button>
    {popup.open && <div className="toolbar-popover account-popover">
      <div className="border-b border-slate-100 px-4 py-4 dark:border-slate-800"><p className="truncate text-sm font-semibold">{login || '本地用户'}</p><p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{message}</p></div>
      <AccountMenuEntries onSelect={popup.close} />
      <div className="border-t border-slate-100 p-2 dark:border-slate-800"><button className="toolbar-entry" onClick={() => { popup.close(); useUIStore.getState().setIsSettingsOpen(true) }}><Settings size={17} />设置</button></div>
    </div>}
  </div>
}
