import { useRef, useState } from 'react'
import { ArrowUpRight, Lock, ShieldCheck } from 'lucide-react'
import { prepareGitHubSync } from '../integrations/autoSync'
import { repositoryName } from '../integrations/cloudAPI'
import useEventStore from '../stores/eventStore'

const createRepository = `https://github.com/new?name=${repositoryName}&visibility=private`
const createToken = 'https://github.com/settings/personal-access-tokens/new?name=TimeScheduler&contents=write'
const link = 'inline-flex items-center gap-0.5 font-semibold text-[var(--workspace-accent-text)] hover:underline'
const step = 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--workspace-accent-surface)] text-xs font-semibold text-[var(--workspace-accent-text)]'
const primary = 'flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--workspace-accent)] px-4 font-semibold text-white hover:bg-blue-700 disabled:opacity-60'

export default function GitHubTokenForm({ renewing = false, onDone }: { renewing?: boolean; onDone?: () => void }) {
  const field = useRef<HTMLInputElement>(null)
  const localCount = useEventStore(s => s.events.size)
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof prepareGitHubSync>>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setBusy(true)
    setError('')
    try {
      if (preview) {
        await preview.connect()
        setPreview(undefined)
        onDone?.()
      } else if (field.current) {
        setPreview(await prepareGitHubSync(field.current.value))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '连接失败，请重试')
    } finally { setBusy(false) }
  }
  return <form autoComplete="off" className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); void submit() }}>
    {preview ? <>
      <div className="space-y-3 rounded-xl bg-[var(--workspace-panel)] p-4">
        <p className="flex items-center gap-2 break-all font-semibold"><Lock size={16} className="shrink-0 text-emerald-600" />{preview.login}/{repositoryName}</p>
        <div className="grid grid-cols-2 border-t border-[var(--workspace-line)] pt-3">
          <p>此设备<strong className="mt-1 block text-base">{localCount} 项日程</strong></p>
          <p>私有仓库<strong className="mt-1 block text-base">{preview.remoteCount === undefined ? '暂无存档' : `${preview.remoteCount} 项日程`}</strong></p>
        </div>
      </div>
      <p className="leading-relaxed">{preview.remoteCount === undefined
        ? '开启后会把本机日程、事件链、类型、分组和学期日期保存到这个私有仓库。'
        : '开启后自动合并本机与云端存档。若两边修改了同一项，会先请你选择保留的版本。'}仓库协作者也能读取存档和历史版本。</p>
    </> : <>
      <ol className="space-y-4 leading-relaxed">
        {!renewing && <li className="flex gap-3">
          <span className={step}>1</span>
          <div><a className={link} href={createRepository} target="_blank" rel="noreferrer">创建私有仓库<ArrowUpRight size={15} /></a>
            <p className="mt-1 text-[var(--workspace-secondary)]">仓库名：<code className="whitespace-nowrap text-[13px]">{repositoryName}</code>。用个人账号创建，选 Private 并添加 README。已建好可跳过。</p>
          </div>
        </li>}
        <li className="flex gap-3">
          <span className={step}>{renewing ? 1 : 2}</span>
          <div><a className={link} href={createToken} target="_blank" rel="noreferrer">生成细粒度令牌<ArrowUpRight size={15} /></a>
            <p className="mt-1 text-[var(--workspace-secondary)]">选 Only select repositories，只勾选{renewing ? repositoryName : '上面的仓库'}。将 Contents 设为 Read and write。每台设备用不同的令牌名称。</p>
          </div>
        </li>
      </ol>
      <label className="block font-medium">GitHub 令牌
        <input ref={field} type="password" required autoComplete="off" spellCheck={false} autoCapitalize="none" disabled={busy}
          className="workspace-input min-h-11" placeholder="github_pat_…" onChange={() => setError('')} />
      </label>
    </>}
    {error && <p role="alert" className="break-words text-rose-700 dark:text-rose-300">{error}</p>}
    <div className="flex gap-2">
      {preview && <button type="button" className="workspace-button shrink-0" disabled={busy} onClick={() => { setPreview(undefined); setError('') }}>返回</button>}
      <button type="submit" className={primary} disabled={busy}>
        {!preview && <ShieldCheck size={18} />}
        {busy ? (preview ? '正在同步…' : '正在检查…') : preview ? (renewing ? '确认更新令牌' : '开启云同步') : '检查连接'}
      </button>
    </div>
    <p className="text-xs leading-relaxed text-[var(--workspace-secondary)]">令牌只发送给 GitHub，确认后加密保存在当前浏览器。请勿在公共设备上连接。</p>
  </form>
}
