import { DatabaseSync } from 'node:sqlite'
import type { Storage } from '../worker/cloudStorage'

// Same synchronous transaction contract as Cloudflare's SQLite-backed Durable Objects.
export function cloudDatabase(): Storage {
  const db = new DatabaseSync(':memory:')
  return {
    sql: {
      exec<T>(sql: string, ...values: (string | number | ArrayBuffer)[]) {
        const rows = db.prepare(sql).all(...values.map(value => value instanceof ArrayBuffer ? new Uint8Array(value) : value))
        return { toArray: () => rows as T[] }
      },
    },
    transactionSync<T>(job: () => T) {
      db.exec('BEGIN')
      try {
        const result = job()
        db.exec('COMMIT')
        return result
      } catch (e) { db.exec('ROLLBACK'); throw e }
    },
  }
}
