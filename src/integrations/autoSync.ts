import useEventStore from '../stores/eventStore'
import useEventGroupStore from '../stores/eventGroupStore'
import useCloudSyncStore from '../stores/cloudSyncStore'
import useAccountDialogStore from '../stores/accountDialogStore'
import usePersistenceStore from '../stores/persistenceStore'
import { browserVault } from './browserVault'
import { CloudAccount, CloudAPIError, checkGitHubToken, completeCloudLogin, ensureCloudRepository, readCloudArchive, refreshCloudAccount, writeCloudArchive } from './cloudAPI'
import { captureArchive, installArchive } from './archive'
import { mergeArchives, sameArchive, SyncConflict } from './syncMerge'
import { Snapshot } from './contracts'

let account: CloudAccount | undefined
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
  return a.provider === b.provider && a.login === b.login && a.userId === b.userId
}
function connected(active: CloudAccount) {
  account = active
  stoppedForAuth = false
  state({ status: 'connecting', provider: active.provider, direct: active.direct, login: active.login, repositoryUrl: active.repositoryUrl, message: '账号已连接，正在同步…' })
}
function disconnected(message: string) {
  ++epoch
  clearTimeout(timer)
  account = undefined
  stoppedForAuth = false
  state({ provider: undefined, direct: undefined, login: undefined, repositoryUrl: undefined, status: 'signed-out', conflict: undefined, lastSynced: undefined, message })
}

export function startAutoSync(): Promise<void> {
  return boot ||= (async () => {
    const hasCallback = /(?:^#|&)ts_oauth(?:=|_error=)/.test(location.hash)
    if (hasCallback) state({ status: 'connecting', message: '正在完成登录…' })
    try {
      const saved = await withSyncLock(async () => {
        if (hasCallback && !localStorage.getItem(logoutPending)) return completeCloudLogin()
        return readAccount()
      })
      if (saved) {
        connected(saved)
        if (hasCallback) useAccountDialogStore.getState().open(saved.provider)
      }
    } catch (e) {
      state({ status: 'error', message: e instanceof Error ? e.message : '登录未完成，请重试' })
      if (hasCallback) useAccountDialogStore.getState().open()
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

async function commitSynced(version: number, before: Snapshot, remote: Snapshot, url: string) {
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
  state({ status: 'synced', lastSynced: Date.now(), repositoryUrl: url, message: '所有更改已同步', conflict: undefined })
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
    await refreshCloudAccount(active)
    if (!current(version)) return
    const repo = await ensureCloudRepository(active), remote = await readCloudArchive(active, repo)
    if (!current(version)) return
    const local = captureArchive()
    if (!remote && active.base) throw new Error('云端存档被删除，已保留此设备的数据。请恢复仓库中的存档后重试')
    let candidate: Snapshot
    try { candidate = remote ? mergeArchives(active.base, local, remote.snapshot) : local }
    catch (error) {
      if (!(error instanceof SyncConflict) || !remote) throw error
      state({ status: 'conflict', conflict: { remote: remote.snapshot, message: error.message }, message: '两台设备修改了同一内容，请选择要保留的版本' }); return
    }
    if (!remote || !sameArchive(candidate, remote.snapshot)) await writeCloudArchive(active, repo, candidate, remote?.sha)
    if (!current(version)) return
    await commitSynced(version, local, candidate, repo.url)
  } catch (error) {
    if (!current(version)) return
    if (error instanceof CloudAPIError && error.status === 401) stoppedForAuth = true
    const message = error instanceof Error ? error.message : '同步未完成，稍后会重试'
    state({ status: navigator.onLine ? 'error' : 'offline', message })
    if (error instanceof CloudAPIError && error.status === 409) later(2000)
  }
}

export async function syncNow(manual = true) {
  if (!account) return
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
      state({ direct: account.direct })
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
  state({ status: 'connecting', message: '正在移除此设备的登录信息…' })
  try {
    await withSyncLock(clearLogin)
    disconnected('已退出，此设备的日程仍然保留')
  } catch {
    state({ status: 'error', message: '未能清除登录信息，请重试退出' })
  }
}
