import { LinkedIdentity, LoginProvider, providerNames } from '../stores/accountDialogStore'
import { browserVault } from './browserVault'
import { CloudAccount, CloudAPIError } from './cloudAPI'
import { Snapshot, validateSnapshot } from './contracts'
import { mergeArchives, sameArchive, SyncConflict } from './syncMerge'

export const managedEndpoint = (import.meta.env.VITE_CLOUD_SERVICE_URL || '').replace(/\/$/, '')
export type LoginCapabilities = Record<LoginProvider, boolean>
type Profile = { account: string; identities: LinkedIdentity[]; revision: number; snapshot?: Snapshot }
type Pending = { provider: LoginProvider; verifier: string; link: boolean; expires: number; endpoint: string }
type Exchange = { key: string; source: Profile; target?: Profile }

async function request<T>(path: string, body?: unknown, active?: CloudAccount): Promise<T> {
  if (!managedEndpoint || (active && active.managed?.endpoint !== managedEndpoint)) throw new Error('云服务地址已更改，请重新登录')
  const url = new URL(managedEndpoint)
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('云服务需要 HTTPS')
  let response: Response
  try {
    response = await fetch(managedEndpoint + path, {
      method: body ? 'POST' : 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(path === '/config' ? 6000 : 25000),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(active ? { Authorization: 'Bearer ' + active.accessToken } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch { throw new Error('暂时无法连接云服务，请检查网络') }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw new CloudAPIError(result?.error || '云服务暂时不可用', response.status)
  return result
}
export const loginCapabilities = () => request<LoginCapabilities>('/config')
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function startManagedLogin(provider: LoginProvider, link: boolean, active?: CloudAccount) {
  if (!window.isSecureContext || !crypto.subtle) throw new Error('请通过 HTTPS 打开网站')
  if (link && !active?.managed) throw new Error('请先登录要保留的账号')
  const verifier = base64(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  const result = await request<{ url: string }>('/start', { provider, challenge, link }, link ? active : undefined)
  const url = new URL(result.url)
  const expected = provider === 'chatgpt' ? 'https://auth.openai.com/api/accounts/authorize' : 'https://dash.cloudflare.com/oauth2/auth'
  if (url.origin + url.pathname !== expected || url.username || url.password || url.searchParams.get('redirect_uri') !== managedEndpoint + '/callback/' + provider) throw new Error('授权地址不匹配')
  await browserVault.set('pending-cloud', { verifier, provider, link, expires: Date.now() + 600000, endpoint: managedEndpoint })
  location.assign(url.href)
}

function validateProfile(profile: Profile, expectedId?: string) {
  if (!profile.account || (expectedId && profile.account !== expectedId) || !Number.isSafeInteger(profile.revision) ||
      profile.revision < 0 || !!profile.snapshot !== (profile.revision > 0)) throw new Error('云端账号或存档版本不匹配')
  if (profile.snapshot) profile.snapshot = validateSnapshot(profile.snapshot)
  return profile
}
export async function readManaged(active: CloudAccount) {
  const profile = validateProfile(await request<Profile>('/read', {}, active), active.managed!.id)
  active.managed!.identities = profile.identities
  return profile
}
export async function saveManaged(active: CloudAccount, revision: number, snapshot: Snapshot) {
  const saved = await request<{revision: number}>('/save', { revision, snapshot }, active)
  if (saved.revision !== revision + 1) throw new Error('未能确认云端版本，请重试')
}
export const revokeManaged = (active: CloudAccount) => request('/logout', {}, active)

export async function exchangeManaged(ticket: string, active: CloudAccount | undefined, local: Snapshot) {
  const pending = await browserVault.get<Pending>('pending-cloud')
  await browserVault.remove('pending-cloud')
  if (ticket === 'cancelled') throw new Error('授权已取消，原有日程和绑定未改变')
  if (!pending || pending.expires < Date.now() || pending.endpoint !== managedEndpoint) throw new Error('登录请求已过期，请重试')
  const { verifier, provider, link } = pending
  const result = await request<Exchange>('/exchange', { ticket, verifier, provider, link }, link ? active : undefined)
  const source = validateProfile(result.source, active?.managed?.id)
  const target = result.target && validateProfile(result.target)
  if (link !== !!target || (link && !active?.managed) || (active && !active.managed)) throw new Error('登录账号与当前设备不匹配，请先退出')
  const identity = (target || source).identities.find(item => item.provider === provider)
  if (!identity) throw new Error('平台身份不匹配')
  const account: CloudAccount = link ? active! : {
    provider, login: identity.label, accessToken: result.key, base: active?.base,
    managed: { id: source.account, identities: source.identities, loginAt: Date.now(), endpoint: managedEndpoint },
  }
  const mine = link && source.snapshot ? mergeArchives(account.base, local, source.snapshot) : local
  const remote = (target || source).snapshot
  const combine = (preference?: 'local' | 'remote') => remote
    ? mergeArchives(link ? undefined : account.base, mine, remote, preference)
    : mine
  let total: number | undefined, conflict: string | undefined
  try { total = combine().events.length }
  catch (e) { if (!(e instanceof SyncConflict)) throw e; conflict = e.message }
  return {
    account, local, source, target, combine,
    review: {
      label: link ? providerNames[account.provider] + ' · ' + account.login : '此设备',
      other: providerNames[provider] + ' · ' + identity.label, linking: link,
      localCount: mine.events.length, remoteCount: remote?.events.length || 0, total, conflict,
    },
    async apply(snapshot: Snapshot) {
      if (target) {
        const saved = await request<{ identities: LinkedIdentity[] }>('/bind', {
          proof: result.key, revision: source.revision, otherRevision: target.revision, snapshot,
        }, account)
        account.managed!.identities = saved.identities
      } else if (!source.snapshot || !sameArchive(source.snapshot, snapshot)) {
        await saveManaged(account, source.revision, snapshot)
      }
    },
  }
}
