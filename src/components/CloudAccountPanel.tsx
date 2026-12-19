import { useEffect, useState } from 'react'
import { AlertTriangle, Github, Cloud, CheckCircle, RefreshCw, WifiOff } from 'lucide-react'
import useCloudSyncStore from '../stores/cloudSyncStore'
import { AccountProvider, providerNames, RepositoryProvider } from '../stores/accountDialogStore'
import { beginCloudLogin, cloudEndpoint, cloudRequest } from '../integrations/cloudAPI'
import { logoutCloud, resolveSyncConflict, syncNow } from '../integrations/autoSync'
import GitHubTokenForm from './GitHubTokenForm'
import { loginCapabilities, LoginCapabilities, managedEndpoint } from '../integrations/managedCloud'
import { ManagedLogin, MergeReview } from './ManagedLogin'

type LoginOptions = Record<RepositoryProvider, boolean> & { githubAuthorizationUrl?: string }

export default function CloudAccountPanel({ initialProvider }: { initialProvider: AccountProvider }) {
  const sync = useCloudSyncStore()
  const [available, setAvailable] = useState<LoginOptions>()
  const [managed, setManaged] = useState<LoginCapabilities>()
  const [unreachable, setUnreachable] = useState(false)
  const [retry, setRetry] = useState(0)
  const [renewing, setRenewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!cloudEndpoint || sync.direct || sync.identities) return
    let active = true
    setAvailable(undefined)
    void cloudRequest('/config').then(result => {
      if (active) setAvailable(result)
    }).catch(() => {
      if (active) setAvailable({ github: false, gitee: false })
    })
    return () => { active = false }
  }, [retry, sync.direct, !!sync.identities])
  useEffect(() => {
    if (!managedEndpoint || (sync.login && !sync.identities)) return
    let active = true
    setUnreachable(false)
    void loginCapabilities().then(value => { if (active) setManaged(value) }).catch(() => { if (active) setUnreachable(true) })
    return () => { active = false }
  }, [retry, sync.login, !!sync.identities])
  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try { await job() }
    catch (e) { setError(e instanceof Error ? e.message : '操作未完成，请重试') }
    finally { setBusy(false) }
  }
  const order: RepositoryProvider[] = initialProvider === 'gitee' ? ['gitee', 'github'] : ['github', 'gitee']
  const providers = order.filter(p => available?.[p])
  const syncing = sync.status === 'syncing' || sync.status === 'connecting'
  const authorizationUrl = available?.githubAuthorizationUrl
  const showLogin = !!cloudEndpoint && !sync.identities && !sync.direct && (!sync.login || sync.status === 'error')
  const showToken = !sync.identities && (!sync.login || (sync.direct && renewing) || (!sync.direct && sync.status === 'error'))
  const checking = !!managedEndpoint && !managed && !unreachable && !sync.login
  const hasManaged = managed?.cloudflare || managed?.chatgpt
  if (sync.review) return <>
    <MergeReview busy={busy} run={run} />
    {error && <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
  </>
  return <div className="space-y-5 text-sm">
    {sync.login ? <section className="space-y-4">
      <div className="rounded-xl bg-[var(--workspace-panel)] p-4">
        <p className="mb-2 flex items-center gap-2 break-all text-base font-semibold">
          {sync.provider === 'github' ? <Github size={18} /> : <Cloud size={18} />}{sync.provider && providerNames[sync.provider]} · {sync.login}
        </p>
        <p role="status" className="flex items-center gap-2 break-words">
          {sync.status === 'synced' ? <CheckCircle size={16} className="shrink-0 text-emerald-600" />
            : sync.status === 'offline' ? <WifiOff className="shrink-0" size={16} />
            : syncing ? <RefreshCw size={16} className="shrink-0 animate-spin" />
            : <AlertTriangle size={16} className="shrink-0 text-amber-600" />}
          {sync.conflict ? '两台设备同时修改了同一项内容，自动同步已暂停。' : sync.message}
        </p>
        {sync.lastSynced && <p className="mt-2 text-xs text-[var(--workspace-secondary)]">上次同步：{new Date(sync.lastSynced).toLocaleString()}</p>}
      </div>
      {sync.conflict && <div className="space-y-3 rounded-lg bg-amber-50 p-3 dark:bg-amber-900/20">
        <p className="break-words">{sync.conflict.message}。选择将应用到整份存档，操作前会在本机备份两个版本。</p>
        <div className="flex flex-wrap gap-2">
          <button className="workspace-button" disabled={busy} onClick={() => void run(() => resolveSyncConflict('local'))}>保留此设备版本</button>
          <button className="workspace-button" disabled={busy} onClick={() => void run(() => resolveSyncConflict('remote'))}>采用云端版本</button>
        </div>
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <button className="header-primary disabled:opacity-50" disabled={busy || syncing || !!sync.conflict} onClick={() => void run(syncNow)}>立即同步</button>
        {sync.repositoryUrl && /^https:\/\/(github\.com|gitee\.com)\//.test(sync.repositoryUrl) && <a className="calendar-control" href={sync.repositoryUrl} target="_blank" rel="noreferrer">查看私有仓库</a>}
        {sync.direct && !sync.conflict && <button className="calendar-control" disabled={busy} onClick={() => setRenewing(!renewing)}>{renewing ? '取消更新' : '更新令牌'}</button>}
        {!sync.direct && sync.provider === 'github' && authorizationUrl && /^https:\/\/github\.com\/settings\/connections\/applications\/[\w-]+$/.test(authorizationUrl) && <a className="calendar-control" href={authorizationUrl} target="_blank" rel="noreferrer">管理 GitHub 授权</a>}
      </div>
    </section> : <>
      <div>
        <h3 className="text-lg font-semibold">{cloudEndpoint || hasManaged || checking ? '登录账号，日程随身同步' : '连接 GitHub 私有仓库'}</h3>
        <p className="mt-1 leading-relaxed text-[var(--workspace-secondary)]">{hasManaged ? '登录后先预览日程，确认后再同步到 Cloudflare。' : cloudEndpoint ? '使用账号登录会自动创建私有仓库。' : checking ? '' : '在另一台设备连接同一个仓库，就能找回日程。'}离线时可继续编辑，联网后自动同步。</p>
      </div>
      {sync.status === 'error' && <p role="alert" className="text-rose-700 dark:text-rose-300">{sync.message}</p>}
      {sync.status === 'signed-out' && sync.message && <p role="status">{sync.message}</p>}
    </>}
    {checking && <p role="status">正在检查账号登录方式…</p>}
    {managedEndpoint && ((!sync.login && managed) || sync.identities) && <ManagedLogin available={managed} busy={busy} run={run} />}
    {unreachable && (!sync.login || sync.identities) && <p>无法连接账号服务。<button className="text-[var(--workspace-accent-text)]" onClick={() => setRetry(n => n + 1)}>重试</button></p>}
    {showLogin && <section className="space-y-3">
      {providers.map(provider => {
        const Icon = provider === 'github' ? Github : Cloud
        return <button key={provider} disabled={busy} onClick={() => void run(() => beginCloudLogin(provider))} className="header-primary min-h-11 w-full">
          <Icon size={18} />使用 {provider === 'github' ? 'GitHub' : 'Gitee'} 账号登录
        </button>
      })}
      {!available ? <p role="status">正在检查登录服务…</p> : providers.length === 0
        ? <p>账号登录暂不可用，可用 GitHub 令牌直连。<button className="text-[var(--workspace-accent-text)]" onClick={() => setRetry(n => n + 1)}>重新检查登录服务</button></p>
        : <p className="text-xs leading-relaxed text-[var(--workspace-secondary)]">登录需授权访问私有仓库。登录令牌加密保存在当前浏览器。</p>}
    </section>}
    {showToken && (checking || (hasManaged && !sync.login) || (showLogin && (providers.length > 0 || !available))
      ? <details className="space-y-4"><summary className="cursor-pointer font-medium text-[var(--workspace-accent-text)]">改用 GitHub 细粒度令牌直连</summary><GitHubTokenForm /></details>
      : <GitHubTokenForm renewing={!!sync.login && sync.direct} onDone={() => setRenewing(false)} />)}
    {error && <p role="alert" className="text-rose-700 dark:text-rose-300">{error}</p>}
    {sync.login && <div className="flex items-center justify-between gap-3 border-t border-[var(--workspace-line)] pt-4">
      <p className="text-xs leading-relaxed text-[var(--workspace-secondary)]">退出只移除此设备的登录信息，本机和云端日程都会保留。</p>
      <button className="workspace-button shrink-0" disabled={busy || syncing} onClick={() => void run(async () => { await logoutCloud(); setRenewing(false) })}>退出登录</button>
    </div>}
  </div>
}
