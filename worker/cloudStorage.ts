import { CloudError, Flow, Provider } from './cloudIdentity'

type Value = string | number | ArrayBuffer
export interface Storage {
  sql: { exec<T>(query: string, ...bindings: Value[]): { toArray(): T[] } }
  transactionSync<T>(run: () => T): T
}
interface Identity { provider: Provider; label: string }
interface Session { account: string; provider: Provider; created: number }
type Ticket = { flow: Flow; code: string }
type Binding = { session: string; primary: string; secondary: string }
const minute = 60000
const stale = () => new CloudError('存档已在其他设备更新，请重新检查后确认', 409)

// All identity moves, session revocations and archive revisions share one SQLite
// transaction boundary. Account IDs come exclusively from a verified identity/session.
export class AccountStorage {
  constructor(private storage: Storage) {
    for (const query of [
      'CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL, expires INTEGER NOT NULL)',
      'CREATE INDEX IF NOT EXISTS pending_expiry ON pending(expires)',
      'CREATE TABLE IF NOT EXISTS identities (key TEXT PRIMARY KEY, account TEXT NOT NULL, provider TEXT NOT NULL, label TEXT NOT NULL, UNIQUE(account, provider))',
      'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, account TEXT NOT NULL, provider TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)',
      'CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires)',
      'CREATE INDEX IF NOT EXISTS session_account ON sessions(account)',
      'CREATE TABLE IF NOT EXISTS archives (account TEXT PRIMARY KEY, revision INTEGER NOT NULL)',
      'CREATE TABLE IF NOT EXISTS parts (account TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(account, part))',
    ]) storage.sql.exec(query)
  }

  private query<T>(query: string, ...args: Value[]) { return this.storage.sql.exec<T>(query, ...args).toArray() }
  private pending(id: string, kind: string, data: Flow | Ticket | Binding) {
    this.query('INSERT INTO pending VALUES (?, ?, ?, ?)', id, kind, JSON.stringify(data), Date.now() + 10 * minute)
  }
  private take<T>(id: string, kind: string): T {
    const row = this.query<{ data: string }>('DELETE FROM pending WHERE id=? AND kind=? AND expires>? RETURNING data', id, kind, Date.now())[0]
    if (!row) throw new CloudError('登录请求已失效或已使用，请重试', 401)
    return JSON.parse(row.data)
  }
  begin(id: string, flow: Flow) {
    this.query('DELETE FROM pending WHERE expires<=?', Date.now())
    this.query('DELETE FROM sessions WHERE expires<=?', Date.now())
    this.pending(id, 'state', flow)
  }
  callback(state: string, id: Provider, code: string, ticket: string, origin: string) {
    const flow = this.take<Flow>(state, 'state')
    if (flow.provider !== id || flow.redirect !== origin + '/callback/' + id || !code || code.length > 4096) throw new CloudError('授权已取消或回调无效')
    this.pending(ticket, 'ticket', { flow, code })
  }
  exchange(ticket: string) { return this.take<Ticket>(ticket, 'ticket') }

  session(id: string, binding = false) {
    const session = this.query<Session>('SELECT account, provider, created FROM sessions WHERE id=? AND expires>?', id, Date.now())[0]
    if (!session) throw new CloudError('登录已失效，请重新登录', 401)
    if (binding && Date.now() - session.created > 15 * minute) throw new CloudError('绑定前请先重新登录当前账号', 403)
    return session
  }
  logout(id: string) { this.query('DELETE FROM sessions WHERE id=?', id) }
  private identities(account: string) {
    return this.query<Identity>('SELECT provider,label FROM identities WHERE account=? ORDER BY provider', account)
  }
  private revision(account: string) {
    return this.query<{ revision: number }>('SELECT revision FROM archives WHERE account=?', account)[0]?.revision ?? 0
  }
  private read(account: string) {
    const revision = this.revision(account)
    const profile = { account, identities: this.identities(account), revision }
    if (!revision) return profile
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const parts = this.query<{ data: ArrayBuffer }>('SELECT data FROM parts WHERE account=? ORDER BY part', account)
    const json = parts.map(part => decoder.decode(part.data, { stream: true })).join('') + decoder.decode()
    return { ...profile, snapshot: JSON.parse(json) }
  }
  private write(account: string, revision: number, data: Uint8Array) {
    if (this.revision(account) !== revision) throw stale()
    this.query('INSERT OR REPLACE INTO archives VALUES (?, ?)', account, revision + 1)
    this.query('DELETE FROM parts WHERE account=?', account)
    const size = 512 * 1024
    for (let i = 0; i < data.length; i += size) {
      this.query('INSERT INTO parts VALUES (?, ?, ?)', account, i / size, data.slice(i, i + size).buffer)
    }
  }
  readSession(id: string) { return this.read(this.session(id).account) }
  save(id: string, revision: number, data: Uint8Array) {
    return this.storage.transactionSync(() => {
      this.write(this.session(id).account, revision, data)
      return { revision: revision + 1 }
    })
  }

  authenticate(flow: Flow, identity: { subject: string; label: string }, tokenHash: string) {
    return this.storage.transactionSync(() => {
      const key = JSON.stringify([flow.provider, flow.client, identity.subject])
      const existing = this.query<{ account: string }>('SELECT account FROM identities WHERE key=?', key)[0]
      const account = existing?.account ?? crypto.randomUUID()
      this.query('INSERT INTO identities VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET label=excluded.label',
        key, account, flow.provider, identity.label.slice(0, 160))
      if (flow.binding) {
        const primary = this.session(flow.binding, true).account
        if (primary === account) throw new CloudError('这两个登录方式已经绑定')
        this.checkPair(primary, account)
        this.pending(tokenHash, 'bind', { session: flow.binding, primary, secondary: account })
        return { source: this.read(primary), target: this.read(account) }
      }
      const now = Date.now()
      this.query('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)', tokenHash, account, flow.provider, now, now + 30 * 1440 * minute)
      return { source: this.read(account) }
    })
  }

  private checkPair(primary: string, secondary: string) {
    const a = this.identities(primary), b = this.identities(secondary)
    if (a.length !== 1 || b.length !== 1 || a[0].provider === b[0].provider) {
      throw new CloudError('账号已绑定其他身份，不能替换已有绑定', 409)
    }
  }
  bind(session: string, proof: string, revision: number, otherRevision: number, data: Uint8Array) {
    return this.storage.transactionSync(() => {
      const pair = this.take<Binding>(proof, 'bind')
      if (pair.session !== session || this.session(session, true).account !== pair.primary) throw new CloudError('请在原登录设备上确认绑定', 403)
      const { primary, secondary } = pair
      this.checkPair(primary, secondary)
      if (this.revision(secondary) !== otherRevision) throw stale()
      this.write(primary, revision, data)
      this.query('UPDATE identities SET account=? WHERE account=?', primary, secondary)
      this.query('DELETE FROM sessions WHERE account IN (?,?) AND id<>?', primary, secondary, session)
      this.query('DELETE FROM parts WHERE account=?', secondary)
      this.query('DELETE FROM archives WHERE account=?', secondary)
      return { identities: this.identities(primary), revision: revision + 1 }
    })
  }
}
