/**
 * One IndexedDB database with a single object store, like a one-table Room database on Android: it
 * survives a reload and a closed tab. Every call rejects when the device refuses.
 */
export class IndexedDb {
  private database: Promise<IDBDatabase> | null = null

  constructor(
    private readonly name: string,
    private readonly store: string,
  ) {}

  /** Runs `work` in one transaction, and resolves with what it handed to `done`. */
  async run<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore, done: (result: T) => void) => void,
  ): Promise<T> {
    const database = await this.open()
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(this.store, mode)
      let result: T
      // It counts once it is durable, not when the last request is queued.
      transaction.oncomplete = () => resolve(result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'))
      work(transaction.objectStore(this.store), (value) => (result = value))
    })
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available')
      const request = indexedDB.open(this.name, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(this.store)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    }).catch((error: unknown) => {
      this.database = null
      throw error
    })
    return this.database
  }
}
