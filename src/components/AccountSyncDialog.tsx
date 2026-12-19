import { Cloud, Info, X } from 'lucide-react'
import useAccountDialogStore from '../stores/accountDialogStore'
import { cancelReview } from '../integrations/autoSync'
import useCloudSyncStore from '../stores/cloudSyncStore'
import CloudAccountPanel from './CloudAccountPanel'
import ModalShell from './ModalShell'

export default function AccountSyncDialog() {
  const provider = useAccountDialogStore(s => s.provider)
  const close = () => {
    if (useCloudSyncStore.getState().review) {
      void cancelReview()
      if (useCloudSyncStore.getState().review) return
    }
    useAccountDialogStore.getState().close()
  }
  const title = '云同步'
  if (!provider) return null
  return <ModalShell title={title} closeLabel="关闭云同步" onClose={close} className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/40 p-2 backdrop-blur-sm sm:p-6">
    <div className="flex w-full flex-col bg-[var(--workspace-paper)] text-[var(--workspace-text)] desktop:max-h-[92dvh] desktop:max-w-lg desktop:overflow-hidden desktop:rounded-2xl desktop:shadow-2xl">
      <header className="hidden shrink-0 items-center justify-between border-b border-[var(--workspace-line)] px-5 py-3 desktop:flex">
        <h2 className="flex items-center gap-2 font-semibold"><Cloud size={20} className="text-[var(--workspace-accent-text)]" />{title}</h2>
        <button aria-label="关闭云同步" onClick={close} className="calendar-control"><X size={18} /></button>
      </header>
      <div className="min-h-0 p-4 desktop:overflow-y-auto desktop:p-6">
        <p role="note" className="mb-4 flex items-start gap-2 rounded-lg bg-[var(--workspace-accent-surface)] px-3 py-2 text-sm leading-5 text-[var(--workspace-accent-text)]">
          <Info aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
          在中国大陆使用云同步，请先开启代理。
        </p>
        <CloudAccountPanel key={provider} initialProvider={provider} />
      </div>
    </div>
  </ModalShell>
}
