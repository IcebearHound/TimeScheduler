import { AccountProvider, LinkedIdentity, RepositoryProvider } from '../stores/accountDialogStore'
import { browserVault } from './browserVault'
import { Snapshot, snapshotRevision, validateSnapshot } from './contracts'

export interface CloudAccount {
  provider: AccountProvider
  managed?: { id: string; endpoint: string; identities: LinkedIdentity[]; loginAt: number }
  direct?: boolean
  accessToken: string
  refreshToken?: string
  expiresAt?: number
  refreshExpiresAt?: number
  login: string
  userId?: number
  base?: Snapshot
  repositoryUrl?: string
}
export const repositoryName = 'time-scheduler-private'
interface PendingLogin { verifier: string; nonce: string; provider: RepositoryProvider; expires: number }
export const cloudEndpoint = (import.meta.env.VITE_AUTH_SERVICE_URL || '').replace(/\/$/, '')
export class CloudAPIError extends Error { constructor(message: string, readonly status: number) { super(message) } }
export async function cloudRequest(path: string, body?: unknown, token?: string) {
  if (!cloudEndpoint) throw new Error('网站尚未开通账号同步，请稍后再试')
  const url = new URL(cloudEndpoint)
  if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('登录服务地址需要 HTTPS')
  let response: Response
  try { response = await fetch(cloudEndpoint + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body || {}), redirect: 'error', signal: AbortSignal.timeout(30000) }) }
  catch { throw new Error(navigator.onLine ? '暂时无法连接同步服务，稍后会自动重试' : '当前离线，修改已保存在此设备') }
  const data = await response.json()
  if (!response.ok) throw new CloudAPIError(data.error || '同步失败，请稍后重试', response.status)
  return data
}
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('')
async function challenge(verifier: string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))), b => b.toString(16).padStart(2, '0')).join('') }
export async function beginCloudLogin(provider: RepositoryProvider) {
  const pending: PendingLogin = { provider, verifier: random(), nonce: random(), expires: Date.now() + 600000 }
  await browserVault.set('pending-login', pending)
  const returnTo = new URL(import.meta.env.BASE_URL, location.origin).href
  try {
    const result = await cloudRequest('/oauth/start', { provider, returnTo, challenge: await challenge(pending.verifier), nonce: pending.nonce })
    const url = new URL(result.url)
    if (url.protocol !== 'https:' || url.host !== (provider === 'github' ? 'github.com' : 'gitee.com') || url.pathname !== (provider === 'github' ? '/login/oauth/authorize' : '/oauth/authorize') || url.username || url.password) throw new Error('授权服务返回了无效地址')
    // Same-tab navigation works on mobile and survives page reloads; no popups or device codes.
    location.assign(url.href)
  } catch (error) { await browserVault.remove('pending-login'); throw error }
}
export async function completeCloudLogin(): Promise<CloudAccount | undefined> {
  const params = new URLSearchParams(location.hash.slice(1)), ticket = params.get('ts_oauth'), failure = params.get('ts_oauth_error')
  if (!ticket && !failure) return undefined
  history.replaceState(null, '', location.pathname + location.search)
  const pending = await browserVault.get<PendingLogin>('pending-login')
  if (!pending || pending.expires < Date.now()) throw new Error('登录已过期，请重新登录')
  if (failure) { await browserVault.remove('pending-login'); throw new Error('未完成平台授权，请重新登录') }
  try {
    const data = await cloudRequest('/oauth/exchange', { ticket, verifier: pending.verifier, nonce: pending.nonce })
    if (data.provider !== pending.provider || typeof data.accessToken !== 'string') throw new Error('授权结果不匹配，请重新登录')
    const account: CloudAccount = { provider: data.provider, accessToken: data.accessToken, refreshToken: data.refreshToken, expiresAt: data.expiresAt, refreshExpiresAt: data.refreshExpiresAt, login: '' }
    await identify(account)
    const previous = await browserVault.get<CloudAccount>('account')
    if (previous?.provider === account.provider && previous.login === account.login && previous.userId === account.userId) { account.base = previous.base; account.repositoryUrl = previous.repositoryUrl }
    await browserVault.set('account', account)
    return account
  } finally { await browserVault.remove('pending-login') }
}
async function identify(account: CloudAccount) {
  const user = await repositoryRequest(account, '/user')
  if (typeof user.login !== 'string' || !/^[\w.-]+$/.test(user.login) || !Number.isSafeInteger(user.id) || user.id <= 0) throw new Error('平台未返回有效账号信息')
  account.login = user.login
  account.userId = user.id
}

// Direct credentials never pass through the optional OAuth service.
async function githubRequest(token: string, path: string, method: string, body?: unknown) {
  let response: Response
  try {
    response = await fetch('https://api.github.com' + path, {
      method, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: method === 'GET' && path.includes('/contents/') ? 'application/vnd.github.object+json' : 'application/vnd.github+json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
    })
  } catch {
    throw new Error(navigator.onLine ? '无法连接 GitHub，请检查网络后重试' : '当前离线，请联网后重试')
  }
  if (!response.ok) {
    if (response.status === 409 && method === 'GET') throw new Error('仓库尚未初始化，请先在 GitHub 添加 README 再重试')
    const messages: Record<number, string> = {
      401: 'GitHub 令牌无效或已过期，请重新生成细粒度令牌',
      403: 'GitHub 拒绝访问，请检查令牌是否对指定仓库有 Contents 读写权限',
      404: `找不到 ${repositoryName}，请确认仓库已创建并已授权给此令牌`,
      409: '云端版本已变化，正在重新同步',
      422: '无法写入存档，请检查默认分支是否允许直接提交',
    }
    const limited = response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0'
    throw new CloudAPIError(limited ? 'GitHub 请求次数已达上限，请稍后重试' : messages[response.status] || `GitHub 请求失败（${response.status}），请稍后重试`, response.status)
  }
  return response.json()
}

export async function checkGitHubToken(input: string) {
  if (!window.isSecureContext || !crypto.subtle) throw new Error('请通过 HTTPS 打开网站后再连接')
  const accessToken = input.trim()
  if (!/^github_pat_\w+$/.test(accessToken)) throw new Error('请使用以 github_pat_ 开头的 GitHub 细粒度令牌')
  const account: CloudAccount = { provider: 'github', direct: true, accessToken, login: '' }
  await identify(account)
  const repo = await ensureCloudRepository(account)
  const remote = await readCloudArchive(account, repo)
  account.repositoryUrl = repo.url
  return { account, remoteCount: remote?.snapshot.events.length }
}

async function repositoryRequest(account: CloudAccount, path: string, method = 'GET', body?: unknown) {
  if (account.managed) throw new Error('此登录方式不使用仓库存档')
  if (account.direct) return githubRequest(account.accessToken, path, method, body)
  return cloudRequest(`/api/${account.provider}`, { path, method, body }, account.accessToken)
}
export async function refreshCloudAccount(account: CloudAccount) {
  if (account.expiresAt && account.expiresAt < Date.now() + 60000) {
    if (!account.refreshToken || (account.refreshExpiresAt && account.refreshExpiresAt <= Date.now())) throw new CloudAPIError('登录已过期，请重新登录', 401)
    const next = await cloudRequest('/oauth/refresh', { provider: account.provider, refreshToken: account.refreshToken })
    if (next.provider !== account.provider || typeof next.accessToken !== 'string' || !next.accessToken) throw new CloudAPIError('授权结果无效，请重新登录', 401)
    const user = await repositoryRequest({ ...account, accessToken: next.accessToken }, '/user')
    if ((account.userId !== undefined && user.id !== account.userId) || user.login !== account.login) throw new CloudAPIError('账号身份发生变化，请重新登录后同步', 401)
    Object.assign(account, next)
    await browserVault.set('account', account)
  }
}
export async function ensureCloudRepository(account: CloudAccount) {
  const path = `/repos/${encodeURIComponent(account.login)}/${repositoryName}`
  let repo
  try { repo = await repositoryRequest(account, path) } catch (e) {
    if (account.direct || !(e instanceof CloudAPIError) || e.status !== 404) throw e
    await repositoryRequest(account, '/user/repos', 'POST', { name: repositoryName, private: true, auto_init: true, description: 'TimeScheduler private archive' })
    repo = await repositoryRequest(account, path)
  }
  if (repo?.private !== true) throw new Error('同名仓库不是私有仓库，已停止同步。请将其设为私有后重试')
  if (account.direct && (repo.owner?.id !== account.userId || repo.name !== repositoryName)) throw new Error('仓库与当前账号不匹配，已停止同步')
  if (!repo.default_branch) throw new Error('私有仓库正在初始化，稍后会自动重试')
  return { path, branch: repo.default_branch as string, url: repo.html_url as string }
}
export type CloudRepository = Awaited<ReturnType<typeof ensureCloudRepository>>
const encode = (text: string) => { const bytes = new TextEncoder().encode(text); let binary = ''; for (const b of bytes) binary += String.fromCharCode(b); return btoa(binary) }
export async function readCloudArchive(account: CloudAccount, repo: CloudRepository): Promise<{ snapshot: Snapshot; sha: string } | undefined> {
  let file
  try { file = await repositoryRequest(account, `${repo.path}/contents/time-scheduler-archive.json?ref=${encodeURIComponent(repo.branch)}`) } catch (e) { if (e instanceof CloudAPIError && e.status === 404) return undefined; throw e }
  // The GitHub Contents API omits inline data for files over 1 MiB. Read that exact blob.
  if (account.direct && file.encoding === 'none' && file.size <= 10 * 1024 * 1024 && /^[a-f0-9]{40,64}$/.test(file.sha)) {
    const blob = await repositoryRequest(account, `${repo.path}/git/blobs/${file.sha}`)
    if (blob.sha !== file.sha) throw new Error('云端文件版本不一致，请重新同步')
    file = blob
  }
  if (file.encoding !== 'base64' || typeof file.content !== 'string' || file.content.length > 16 * 1024 * 1024 || typeof file.sha !== 'string' || !file.sha) throw new Error('云端存档无法读取，请检查仓库文件')
  try {
    const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, '')), c => c.charCodeAt(0))))
    if (raw.version !== 1 || await snapshotRevision(raw.snapshot) !== raw.sha256) throw new Error()
    return { snapshot: validateSnapshot(raw.snapshot), sha: file.sha }
  } catch { throw new Error('云端存档核验失败，已保留此设备的数据') }
}
export async function writeCloudArchive(account: CloudAccount, repo: CloudRepository, snapshot: Snapshot, sha?: string) {
  const sha256 = await snapshotRevision(snapshot)
  const archive = JSON.stringify({ version: 1, sha256, snapshot })
  if (account.direct && new Blob([archive]).size > 10 * 1024 * 1024) throw new Error('存档超过 10 MiB，已暂停同步。请先导出备份再精简日程')
  await repositoryRequest(account, `${repo.path}/contents/time-scheduler-archive.json`, account.provider === 'gitee' && !sha ? 'POST' : 'PUT', { message: 'Sync TimeScheduler archive', branch: repo.branch, content: encode(archive), ...(sha ? { sha } : {}) })
  const verified = await readCloudArchive(account, repo)
  if (!verified || await snapshotRevision(verified.snapshot) !== sha256) throw new Error('同步后的内容尚未核验成功，稍后会重新检查')
  return verified
}
