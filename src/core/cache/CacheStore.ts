/** Where the sealed copies are kept, per user. Every method rejects when the device refuses. */
export interface CacheStore {
  /** The user's wrapped cache key, or null while they have none. */
  key(userId: string): Promise<string | null>
  /** Gives the user a new key, and drops everything sealed with the one before. */
  start(userId: string, wrappedKey: string): Promise<void>
  get(userId: string, name: string): Promise<string | null>
  /**
   * Keeps a copy, unless the user's key is not `wrappedKey` any more: another tab replaced it, or
   * everything was deleted. Returns whether it was kept.
   */
  put(userId: string, name: string, sealed: string, wrappedKey: string): Promise<boolean>
  /** Deletes everything, except what is `userId`'s. */
  keepOnly(userId: string | null): Promise<void>
}

const DATABASE = 'uangku-offline'
const STORE = 'copies'
/** The name the wrapped key is kept under; no copy has an empty name. */
const KEY = ''

type RowKey = [userId: string, name: string]

/** IndexedDB, like Room on Android: it survives a reload and a closed tab. */
export class IndexedDbCacheStore implements CacheStore {
  private database: Promise<IDBDatabase> | null = null

  key(userId: string): Promise<string | null> {
    return this.get(userId, KEY)
  }

  async get(userId: string, name: string): Promise<string | null> {
    const value = await this.run<unknown>('readonly', (store, done) => {
      const row: RowKey = [userId, name]
      const request = store.get(row)
      request.onsuccess = () => done(request.result)
    })
    return typeof value === 'string' ? value : null
  }

  async start(userId: string, wrappedKey: string): Promise<void> {
    await this.run<void>('readwrite', (store, done) => {
      deleteRows(
        store,
        ([owner]) => owner === userId,
        () => {
          store.put(wrappedKey, [userId, KEY])
          done()
        },
      )
    })
  }

  put(userId: string, name: string, sealed: string, wrappedKey: string): Promise<boolean> {
    // One transaction: no other tab can replace the key between the check and the write.
    return this.run<boolean>('readwrite', (store, done) => {
      const current = store.get([userId, KEY])
      current.onsuccess = () => {
        const same = current.result === wrappedKey
        if (same) store.put(sealed, [userId, name])
        done(same)
      }
    })
  }

  async keepOnly(userId: string | null): Promise<void> {
    await this.run<void>('readwrite', (store, done) =>
      deleteRows(store, ([owner]) => owner !== userId, done),
    )
  }

  private async run<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore, done: (result: T) => void) => void,
  ): Promise<T> {
    const database = await this.open()
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode)
      let result: T
      // It counts once it is durable, not when the last request is queued.
      transaction.oncomplete = () => resolve(result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'))
      work(transaction.objectStore(STORE), (value) => (result = value))
    })
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available')
      const request = indexedDB.open(DATABASE, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    }).catch((error: unknown) => {
      this.database = null
      throw error
    })
    return this.database
  }
}

function deleteRows(store: IDBObjectStore, matches: (row: RowKey) => boolean, done: () => void) {
  const request = store.getAllKeys()
  request.onsuccess = () => {
    for (const row of request.result as RowKey[]) if (matches(row)) store.delete(row)
    done()
  }
}
