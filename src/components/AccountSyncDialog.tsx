import { X } from 'lucide-react'
import useAccountDialogStore from '../stores/accountDialogStore'
import CloudAccountPanel from './CloudAccountPanel'
import ModalShell from './ModalShell'

export default function AccountSyncDialog() {
  const provider = useAccountDialogStore(s => s.provider)
  const close = useAccountDialogStore(s => s.close)
  const title = '用户账号与私有仓库同步'
  if (!provider) return null
  return <ModalShell title={title} closeLabel="关闭工作台" onClose={close} className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-6">
    <div className="account-sync-panel flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white text-slate-800 shadow-2xl dark:bg-slate-900 dark:text-slate-200">
      <header className="hidden items-center justify-between border-b p-4 dark:border-slate-700 desktop:flex"><h2 className="font-bold">{title}</h2><button aria-label="关闭工作台" onClick={close} className="calendar-control"><X size={18} /></button></header>
      <div className="min-h-0 overflow-y-auto p-4 sm:p-6"><CloudAccountPanel key={provider} initialProvider={provider} /></div>
    </div>
  </ModalShell>
}
