import { History } from 'lucide-react'
import { useRef } from 'react'
import { installArchive } from '../integrations/archive'
import { validateSnapshot } from '../integrations/contracts'
import { dialogAlert, dialogConfirm } from '../utils/dialog'
import useUIStore from '../stores/uiStore'

export default function RestoreBackupButton({ className, fileLabel = '选择完整备份' }: { className: string; fileLabel?: string }) {
  const file = useRef<HTMLInputElement>(null)
  return <>
    <button type="button" className={className} onClick={() => file.current?.click()}><History aria-hidden="true" size={16} />恢复备份</button>
    <input ref={file} aria-label={fileLabel} type="file" accept=".json" hidden onChange={async e => {
      const chosen = e.target.files?.[0]; e.target.value = ''
      if (!chosen) return
      try {
        if (chosen.size > 10 * 1024 * 1024) throw new Error('备份文件不能超过 10 MB')
        const snapshot = validateSnapshot(JSON.parse(await chosen.text()))
        if (await dialogConfirm(`恢复 ${snapshot.events.length} 个事件和 ${snapshot.groups.length} 个事件组，将替换当前日程；可通过撤销恢复。`, '恢复备份')) {
          installArchive(snapshot, '恢复完整备份', { replaceProtected: true })
          useUIStore.getState().addToast('备份已恢复，可撤销')
        }
      } catch (error) { dialogAlert(error instanceof Error ? error.message : '备份文件无法读取') }
    }} />
  </>
}
