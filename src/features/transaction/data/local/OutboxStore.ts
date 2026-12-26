import { IndexedDb } from '@/core/platform/IndexedDb'
import type { QueueFailure } from '../../domain/model/QueuedTransaction'

/** A row of the queue. Only `sealed` says what was recorded. */
export interface OutboxRow {
  userId: string
  id: string
  createdAt: string
  state: 'pending' | 'failed'
  reason: QueueFailure | null
  attempted: boolean
  sealed: string
}

/** Where the queue is kept, per user. Every method rejects when the device refuses. */
export interface OutboxStore {
  list(userId: string): Promise<OutboxRow[]>
  add(row: OutboxRow): Promise<void>
  /**
   * Replaces a row by what `change` makes of it: `delete` drops it, `null` leaves it. No other tab gets
   * in between. Returns whether it changed.
   */
  change(
    userId: string,
    id: string,
    change: (row: OutboxRow) => OutboxRow | 'delete' | null,
  ): Promise<boolean>
  clear(userId: string): Promise<void>
}

/** Apart from the copies in `uangku-offline`, which are deleted far more easily than these may be. */
const DATABASE = 'uangku-outbox'
const STORE = 'entries'

export class IndexedDbOutboxStore implements OutboxStore {
  private readonly database = new IndexedDb(DATABASE, STORE)

  async list(userId: string): Promise<OutboxRow[]> {
    const rows = await this.database.run<OutboxRow[]>('readonly', (store, done) => {
      const request = store.getAll()
      request.onsuccess = () => done(request.result as OutboxRow[])
    })
    return rows.filter((row) => row.userId === userId)
  }

  async add(row: OutboxRow): Promise<void> {
    // `add` refuses an id that is there already, which would be another version of it.
    await this.database.run<void>('readwrite', (store) => store.add(row, [row.userId, row.id]))
  }

  change(
    userId: string,
    id: string,
    change: (row: OutboxRow) => OutboxRow | 'delete' | null,
  ): Promise<boolean> {
    return this.database.run<boolean>('readwrite', (store, done) => {
      const request = store.get([userId, id])
      request.onsuccess = () => {
        const row = request.result as OutboxRow | undefined
        const next = row ? change(row) : null
        if (next === 'delete') store.delete([userId, id])
        else if (next) store.put(next, [userId, id])
        done(next !== null)
      }
    })
  }

  async clear(userId: string): Promise<void> {
    await this.database.run<void>('readwrite', (store) => {
      const request = store.getAllKeys()
      request.onsuccess = () => {
        for (const key of request.result as [string, string][]) {
          if (key[0] === userId) store.delete(key)
        }
      }
    })
  }
}
