import { randomUUID } from 'node:crypto'
import { actionsSchema, Snapshot, snapshotRevision, validateSnapshot } from '../src/integrations/contracts'

export class ArchiveBridge {
  private archive?: { client: string; lastSeen: number; snapshot: Snapshot; revision: string }
  private connectionEpoch = 0
  private pending?: { id: string; actions: unknown; revision: string; expires: number; resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }

  private checkOwner(client: string) {
    if (this.archive && this.archive.client !== client && Date.now() - this.archive.lastSeen < 10000) throw new Error('另一个网页正在连接存档，请先断开它')
  }

  async heartbeat(client: string, input: unknown) {
    this.checkOwner(client)
    const epoch = this.connectionEpoch
    const snapshot = validateSnapshot(input)
    const revision = await snapshotRevision(snapshot)
    if (epoch !== this.connectionEpoch) throw new Error('连接已断开')
    this.checkOwner(client)
    // A reader must never see a new snapshot paired with the previous revision.
    this.archive = { client, lastSeen: Date.now(), snapshot, revision }
    const p = this.pending
    return { revision, command: p ? { id: p.id, actions: p.actions, revision: p.revision, expires: p.expires } : null }
  }
  read() {
    const archive = this.archive
    if (!archive || Date.now() - archive.lastSeen > 5000) throw new Error('存档网页未连接或已休眠，请打开网页并连接本机服务')
    return { snapshot: archive.snapshot, revision: archive.revision }
  }
  apply(actions: unknown, revision: string) {
    actionsSchema.parse(actions)
    if (this.read().revision !== revision) throw new Error('存档版本冲突，请重新读取')
    if (this.pending) throw new Error('已有操作正在执行')
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending = undefined; reject(new Error('网页未及时确认；请读取存档核验操作结果后再重试')) }, 20000)
      this.pending = { id: randomUUID(), actions, revision, expires: Date.now() + 18000, resolve, reject, timer }
    })
  }
  async acknowledge(client: string, id: string, result: { error?: string; snapshot?: unknown }) {
    const p = this.pending
    if (client !== this.archive?.client || p?.id !== id) throw new Error('操作已过期或不属于当前网页')
    if (result.error) { clearTimeout(p.timer); this.pending = undefined; p.reject(new Error(result.error)); return }
    if (!result.snapshot) throw new Error('缺少执行后的存档')
    const snapshot = validateSnapshot(result.snapshot), revision = await snapshotRevision(snapshot)
    if (client !== this.archive?.client || this.pending !== p) throw new Error('操作已过期或不属于当前网页')
    clearTimeout(p.timer); this.pending = undefined
    this.archive = { client, lastSeen: Date.now(), snapshot, revision }
    p.resolve({ applied: true, revision, eventCount: snapshot.events.length })
  }
  disconnect() {
    if (this.pending) { clearTimeout(this.pending.timer); this.pending.reject(new Error('连接已断开')); this.pending = undefined }
    this.connectionEpoch++; this.archive = undefined
  }
}
