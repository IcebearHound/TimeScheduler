import useEventStore from '../stores/eventStore'
import useEventGroupStore from '../stores/eventGroupStore'
import useCloudSyncStore from '../stores/cloudSyncStore'
import useAccountDialogStore, { LoginProvider } from '../stores/accountDialogStore'
import usePersistenceStore from '../stores/persistenceStore'
import { browserVault } from './browserVault'
import { CloudAccount, CloudAPIError, checkGitHubToken, completeCloudLogin, ensureCloudRepository, readCloudArchive, refreshCloudAccount, writeCloudArchive } from './cloudAPI'
import { captureArchive, installArchive } from './archive'
import { mergeArchives, sameArchive, SyncConflict } from './syncMerge'
import { Snapshot } from './contracts'
import { exchangeManaged, readManaged, revokeManaged, saveManaged, startManagedLogin } from './managedCloud'

let account: CloudAccount | undefined
let review: Awaited<ReturnType<typeof exchangeManaged>> | undefined
let confirming = false
let boot: Promise<void> | undefined
let running = false, queued = false, epoch = 0, stoppedForAuth = false
let timer: ReturnType<typeof setTimeout> | undefined
const state = useCloudSyncStore.setState
const logoutPending = 'time-scheduler:logout-pending'
function withSyncLock<T>(job: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request('time-scheduler-cloud-sync', job) : job()
}
async function clearLogin() {
  await browserVault.remove('account')
  await browserVault.remove('pending-login')
  await browserVault.remove('pending-cloud')
  localStorage.removeItem(logoutPending)
}
// The tab may have closed after the click, before IndexedDB committed the deletion.
async function readAccount() {
  if (localStorage.getItem(logoutPending)) await clearLogin()
  return browserVault.get<CloudAccount>('account')
}
function later(delay = 1500) {
  if (!account) return
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(false), delay)
}
function edited() {
  if (useCloudSyncStore.getState().status === 'synced') state({ status: 'syncing', message: '更改已保存在此设备，等待同步…' })
  later()
}
function current(version: number) { return account && epoch === version }
function sameAccount(a: CloudAccount, b: CloudAccount) {
  if (a.managed || b.managed) return !!a.managed && a.managed.id === b.managed?.id && a.managed.endpoint === b.managed.endpoint
  return a.provider === b.provider && a.login === b.login && a.userId === b.userId
}
function connected(active: CloudAccount) {
  account = active
  stoppedForAuth = false
  state({ status: 'connecting', provider: active.provider, direct: active.direct, login: active.login, repositoryUrl: active.repositoryUrl,
    identities: active.managed?.identities, loginAt: active.managed?.loginAt, message: '账号已连接，正在同步…' })
}
function disconnected(message: string) {
  ++epoch
  clearTimeout(timer)
  account = undefined
  stoppedForAuth = false
  review = undefined
  state({ provider: undefined, login: undefined, direct: undefined, identities: undefined, loginAt: undefined, review: undefined,
    repositoryUrl: undefined, status: 'signed-out', conflict: undefined, lastSynced: undefined, message })
}

export function startAutoSync(): Promise<void> {
  return boot ||= (async () => {
    const hasCallback = /(?:^#|&)ts_oauth(?:=|_error=)/.test(location.hash)
    const ticket = new URLSearchParams(location.hash.slice(1)).get('ts_login')
    if (ticket) history.replaceState(null, '', location.pathname + location.search)
    if (hasCallback || ticket) state({ status: 'connecting', message: '正在完成登录…' })
    try {
      const saved = await withSyncLock(async () => {
        if (hasCallback && !ticket && !localStorage.getItem(logoutPending)) return completeCloudLogin()
        return readAccount()
      })
      if (saved) {
        connected(saved)
        if (hasCallback) useAccountDialogStore.getState().open(saved.provider)
      }
      if (ticket) {
        review = await exchangeManaged(ticket, saved, captureArchive())
        state({ status: 'review', review: review.review, message: '请确认要合并的日程' })
        useAccountDialogStore.getState().open(review.account.provider)
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : '登录未完成，请重试'
      state({ status: 'error', message, loginError: ticket ? message : undefined })
      if (hasCallback || ticket) useAccountDialogStore.getState().open()
    }
    useEventStore.subscribe((next, prev) => { if (next.events !== prev.events || next.eventChains !== prev.eventChains || next.eventTypes !== prev.eventTypes || next.semesterStartDate !== prev.semesterStartDate) edited() })
    useEventGroupStore.subscribe((next, prev) => { if (next.groups !== prev.groups || next.groupOrder !== prev.groupOrder) edited() })
    window.addEventListener('online', () => { stoppedForAuth = false; later(0) })
    window.addEventListener('offline', () => { if (account && !useCloudSyncStore.getState().conflict) state({ status: 'offline', message: '当前离线，修改已保存在此设备，联网后自动同步' }) })
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') later(0) })
    window.addEventListener('focus', () => later(0))
    setInterval(() => { if (document.visibilityState === 'visible') later(0) }, 30000)
    await syncNow()
  })()
}

export async function loginManaged(provider: LoginProvider, link = false) {
  await startAutoSync()
  if (review || (account && !account.managed)) throw new Error('请先完成当前同步或退出登录')
  if (Object.keys(usePersistenceStore.getState().issues).length) throw new Error('请先处理此设备的存储问题')
  if (link && useCloudSyncStore.getState().status !== 'synced') throw new Error('请先完成当前账号的同步')
  await startManagedLogin(provider, link, account)
}

export async function cancelReview() {
  if (confirming || !review) return
  const pending = review
  review = undefined
  state({ review: undefined, status: account ? 'connecting' : 'signed-out', message: '本次合并已取消' })
  if (!pending.target) void revokeManaged(pending.account).catch(() => {})
  await syncNow()
}

type MergeBackup = { local: Snapshot; primary?: Snapshot; other?: Snapshot; savedAt: number }
export async function readMergeBackup() {
  const active = account?.managed
  if (!active) return
  const bound = active.identities.length === 2 && await browserVault.get<MergeBackup>('before-bind:' + active.id)
  const backup = bound || await browserVault.get<MergeBackup>('before-login:' + active.id)
  if (account?.managed?.id === active.id) return backup
}

export async function confirmReview(preference?: 'local' | 'remote') {
  if (confirming) return
  confirming = true
  return withSyncLock(async () => {
    const pending = review
    if (!pending) throw new Error('请重新登录')
    const stored = await readAccount()
    if (account ? !stored || stored.accessToken !== account.accessToken : !!stored) throw new Error('其他页面已切换登录状态，请刷新')
    if (Object.keys(usePersistenceStore.getState().issues).length || !sameArchive(pending.local, captureArchive())) throw new Error('本机存档已变化，请取消并重试')
    const candidate = pending.combine(preference)
    const primary = pending.source.snapshot
    const backup: MergeBackup = {
      local: pending.local, primary: primary && !sameArchive(pending.local, primary) ? primary : undefined,
      other: pending.target?.snapshot, savedAt: Date.now(),
    }
    await browserVault.set((pending.target ? 'before-bind:' : 'before-login:') + pending.source.account, backup)
    await pending.apply(candidate)
    review = undefined
    ++epoch
    connected(pending.account)
    state({ review: undefined, conflict: undefined, loginError: undefined })
    try {
      await browserVault.set('account', pending.account)
      await commitSynced(epoch, pending.local, candidate)
    } catch {
      state({ status: 'error', message: '云端已保存，本机未能完成更新，请导出备份并检查存储空间' })
    }
  }).finally(() => { confirming = false })
}

// A read-only preview precedes any credential storage, archive upload or local merge.
export async function prepareGitHubSync(input: string) {
  await startAutoSync()
  const version = epoch
  const { account: next, remoteCount } = await checkGitHubToken(input)
  if (account && !sameAccount(account, next)) throw new Error('令牌属于其他账号，请先退出当前账号再切换')
  const activate = async () => {
    const stored = await readAccount()
    if (version !== epoch || (account ? !stored || !sameAccount(stored, account) : !!stored)) {
      throw new Error('登录状态已变化，请刷新后重新连接')
    }
    next.base = account?.base
    await browserVault.set('account', next)
    ++epoch
    connected(next)
  }
  return {
    login: next.login, remoteCount,
    async connect() {
      await withSyncLock(activate)
      await syncNow()
    },
  }
}

async function commitSynced(version: number, before: Snapshot, remote: Snapshot, url?: string) {
  if (!current(version)) return
  const latest = captureArchive()
  let merged: Snapshot
  try { merged = sameArchive(before, latest) ? remote : mergeArchives(before, latest, remote) }
  catch (error) { state({ status: 'conflict', conflict: { remote, message: (error as Error).message }, message: '有同时修改的内容，需要选择保留的版本' }); return }
  if (!sameArchive(latest, merged)) installArchive(merged, '自动同步存档')
  account!.base = remote; account!.repositoryUrl = url
  await browserVault.set('account', account)
  if (!current(version)) return
  if (!sameArchive(captureArchive(), remote)) { state({ status: 'syncing', message: '此设备有新更改，正在继续同步…' }); later(100); return }
  state({ status: 'synced', lastSynced: Date.now(), repositoryUrl: url, identities: account!.managed?.identities,
    message: '所有更改已同步', conflict: undefined })
}

async function syncOnce() {
  if (Object.keys(usePersistenceStore.getState().issues).length) {
    if (account) state({ status: 'error', message: '本地存档需要处理，自动同步已暂停。请先导出备份并检查存储状态。' })
    return
  }
  if (!account || stoppedForAuth || useCloudSyncStore.getState().conflict) return
  if (!navigator.onLine) { state({ status: 'offline', message: '当前离线，修改已保存在此设备，联网后自动同步' }); return }
  const version = epoch, active = account
  state({ status: 'syncing', message: '正在同步…' })
  try {
    let remote: Snapshot | undefined, url: string | undefined, save: (snapshot: Snapshot) => Promise<unknown>
    if (active.managed) {
      const profile = await readManaged(active)
      remote = profile.snapshot
      save = snapshot => saveManaged(active, profile.revision, snapshot)
    } else {
      await refreshCloudAccount(active)
      if (!current(version)) return
      const repo = await ensureCloudRepository(active), file = await readCloudArchive(active, repo)
      remote = file?.snapshot
      url = repo.url
      save = snapshot => writeCloudArchive(active, repo, snapshot, file?.sha)
    }
    if (!current(version)) return
    const local = captureArchive()
    if (!remote && active.base) throw new Error('云端存档被删除，已保留此设备的数据。请恢复存档后重试')
    let candidate: Snapshot
    try { candidate = remote ? mergeArchives(active.base, local, remote) : local }
    catch (error) {
      if (!(error instanceof SyncConflict) || !remote) throw error
      state({ status: 'conflict', conflict: { remote, message: error.message }, message: '两台设备修改了同一内容，请选择要保留的版本' }); return
    }
    if (!remote || !sameArchive(candidate, remote)) await save(candidate)
    if (!current(version)) return
    await commitSynced(version, local, candidate, url)
  } catch (error) {
    if (!current(version)) return
    if (error instanceof CloudAPIError && error.status === 401) stoppedForAuth = true
    const message = error instanceof Error ? error.message : '同步未完成，稍后会重试'
    state({ status: navigator.onLine ? 'error' : 'offline', message })
    if (error instanceof CloudAPIError && error.status === 409) later(2000)
  }
}

export async function syncNow(manual = true) {
  if (!account || review) return
  if (manual) stoppedForAuth = false
  if (running) { queued = true; return }
  running = true
  try {
    const run = async () => {
      // Refresh credentials from other tabs while retaining this tab's merge baseline.
      const stored = await readAccount()
      if (!account) return
      if (!stored || !sameAccount(stored, account)) {
        disconnected('账号已在其他页面退出或切换，请重新登录')
        return
      }
      if (stored.accessToken !== account.accessToken) stoppedForAuth = false
      account = { ...stored, base: account.base }
      state({ direct: account.direct, provider: account.provider, login: account.login, loginAt: account.managed?.loginAt })
      await syncOnce()
    }
    await withSyncLock(run)
  } catch (e) {
    if (account) state({ status: 'error', message: e instanceof Error ? e.message : '无法恢复登录状态' })
  } finally { running = false; if (queued) { queued = false; later() } }
}

export async function resolveSyncConflict(choice: 'local' | 'remote') {
  const resolve = async () => {
    const conflict = useCloudSyncStore.getState().conflict
    if (!account || !conflict) return
    const version = epoch, stored = await readAccount()
    if (!current(version)) return
    if (!stored || !sameAccount(stored, account)) throw new Error('账号已在其他页面退出或切换，请重新登录')
    account = { ...stored, base: account.base }
    // Serialize with logout so this write cannot restore credentials after another tab clears them.
    const before = captureArchive()
    await browserVault.set('conflict-backup', { local: before, remote: conflict.remote, savedAt: Date.now() })
    if (!current(version)) return
    if (!sameArchive(before, captureArchive())) throw new Error('此设备的日程刚有更新，请再选择一次')
    if (choice === 'remote') installArchive(conflict.remote, '采用云端存档')
    account.base = conflict.remote
    await browserVault.set('account', account)
    if (!current(version)) return
    state({ conflict: undefined, message: '正在继续同步…' }); later(0)
  }
  await withSyncLock(resolve)
}
export async function logoutCloud() {
  // Set the intent synchronously; it contains no credentials or account information.
  try { localStorage.setItem(logoutPending, '1') } catch { /* Still clear the vault if local storage is full. */ }
  if (account?.managed && navigator.onLine) void revokeManaged(account).catch(() => {})
  state({ status: 'connecting', loginError: undefined, message: '正在移除此设备的登录信息…' })
  try {
    await withSyncLock(clearLogin)
    disconnected('已退出，此设备的日程仍然保留')
  } catch {
    state({ status: 'error', message: '未能清除登录信息，请重试退出' })
  }
}
