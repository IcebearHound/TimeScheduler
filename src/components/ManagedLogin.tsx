import { useEffect, useState } from 'react'
import { CheckCircle, Link2 } from 'lucide-react'
import { cancelReview, confirmReview, loginManaged, readMergeBackup } from '../integrations/autoSync'
import { downloadJSON } from '../utils/download'
import { LoginCapabilities } from '../integrations/managedCloud'
import { LoginProvider, providerNames } from '../stores/accountDialogStore'
import useCloudSyncStore from '../stores/cloudSyncStore'

const providers: LoginProvider[] = ['cloudflare', 'chatgpt']
const primary = 'header-primary !min-h-11 disabled:cursor-not-allowed disabled:opacity-50'
type Props = {
  available?: LoginCapabilities
  busy: boolean
  run: (job: () => Promise<void>) => Promise<void>
}

function BackupDownloads() {
  const [backup, setBackup] = useState<Awaited<ReturnType<typeof readMergeBackup>>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void readMergeBackup().then(result => { if (active) setBackup(result) }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [])
  if (failed) return <p role="alert">无法读取本机合并备份</p>
  if (!backup) return null
  const labels = { local: '此设备', primary: '当前账号', other: '另一账号' }
  return <details>
    <summary className="cursor-pointer font-medium text-[var(--workspace-accent-text)]">导出合并前备份</summary>
    <p className="my-2 text-xs leading-relaxed text-[var(--workspace-secondary)]">{new Date(backup.savedAt).toLocaleString()} · 下载的 JSON 文件未加密，可在设置中恢复。</p>
    <div className="flex flex-wrap gap-2">
      {(['local', 'primary', 'other'] as const).map(key => backup[key] && <button key={key} className="workspace-button"
        onClick={() => downloadJSON(backup[key], '合并前-' + labels[key] + '.json')}>{labels[key]} · {backup[key].events.length} 项</button>)}
    </div>
  </details>
}

export function ManagedLogin({ available, busy, run }: Props) {
  const { identities, provider, status, loginAt, loginError } = useCloudSyncStore()
  const renew = status === 'error' || (identities?.length === 1 && loginAt && Date.now() - loginAt >= 15 * 60000)
  const linking = !!identities && !renew
  const choices = providers.filter(id => {
    if (!available?.[id]) return false
    if (!identities) return true
    return renew ? id === provider : !identities.some(i => i.provider === id)
  })
  return <section className="space-y-3">
    {identities && <>
      <h3 className="flex items-center gap-2 font-semibold"><Link2 size={16} />登录与绑定</h3>
      {identities.map(item => <div key={item.provider} className="flex items-center gap-2">
        <CheckCircle size={16} className="shrink-0 text-emerald-600" />
        <span className="min-w-0 break-all">{providerNames[item.provider]} · {item.label}</span>
      </div>)}
      <p className="text-xs leading-relaxed text-[var(--workspace-secondary)]">{identities.length === 2
        ? '两种登录方式已绑定，登录任一账号都能访问同一份日程。'
        : renew ? '绑定前需要重新验证当前账号。' : '验证另一个账号后，先预览两边的日程，再确认合并。'}</p>
      {loginError && <p role="alert" className="text-rose-700 dark:text-rose-300">{loginError}</p>}
    </>}
    {choices.length > 0 && <div className="grid gap-2">
      {choices.map(id => <button key={id} className={id === 'cloudflare' ? primary : 'min-h-11 rounded-lg bg-slate-900 px-4 font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900'}
        data-oai-siwc-button={id === 'chatgpt' ? '' : undefined}
        disabled={busy || (linking && status !== 'synced')} onClick={() => void run(() => loginManaged(id, linking))}>
        {linking ? '绑定 ' + providerNames[id] : identities ? '重新登录 ' + providerNames[id] : '使用 ' + providerNames[id] + ' 登录'}
      </button>)}
    </div>}
    {identities && <BackupDownloads />}
    {available && identities?.length !== 2 && providers.some(id => !available[id]) &&
      <p className="text-xs text-[var(--workspace-secondary)]">{providers.filter(id => !available[id]).map(id => providerNames[id]).join('、')} 登录暂未开通。</p>}
  </section>
}

export function MergeReview({ busy, run }: Omit<Props, 'available'>) {
  const data = useCloudSyncStore(s => s.review)!
  const [choice, setChoice] = useState<'local' | 'remote'>()
  return <section className="space-y-4 text-sm">
    <h3 className="text-lg font-semibold">{data.linking ? '合并日程并绑定账号' : '确认同步日程'}</h3>
    <div className="divide-y divide-[var(--workspace-line)] rounded-xl bg-[var(--workspace-panel)] px-4">
      {[[data.label, data.localCount], [data.other, data.remoteCount]].map(([label, count]) =>
        <div key={label} className="flex items-center justify-between gap-3 py-3">
          <span className="min-w-0 break-all">{label}</span><strong className="shrink-0">{count} 项</strong>
        </div>)}
    </div>
    {data.conflict ? <fieldset className="space-y-2 rounded-xl border border-amber-400 p-3">
      <legend className="px-1 font-medium">冲突内容优先保留哪一边？</legend>
      <p className="break-words">{data.conflict}。仅对冲突字段应用以下选择，其他内容自动合并。</p>
      {(['local', 'remote'] as const).map(value => <label key={value} className="flex min-h-10 items-center gap-2 break-all">
        <input type="radio" name="preference" checked={choice === value} onChange={() => setChoice(value)} />
        {value === 'local' ? data.label : data.other}
      </label>)}
    </fieldset> : <p className="font-medium">合并后共 {data.total} 项日程</p>}
    <p className="leading-relaxed text-[var(--workspace-secondary)]">
      {data.linking ? '绑定后两个账号将共用同一份存档，其他设备需要重新登录。绑定不能在此撤销。' : '开启后，日程、事件链、类型、分组和学期日期将同步到 Cloudflare。'}
      合并前会在本机保存一份加密备份。
    </p>
    <div className="flex gap-2">
      <button className="workspace-button shrink-0" disabled={busy} onClick={() => void run(cancelReview)}>取消</button>
      <button className={primary + ' !flex-1'} disabled={busy || (!!data.conflict && !choice)} onClick={() => void run(() => confirmReview(choice))}>
        {busy ? '正在处理…' : data.linking ? '确认合并并绑定' : '合并并开启同步'}
      </button>
    </div>
  </section>
}
