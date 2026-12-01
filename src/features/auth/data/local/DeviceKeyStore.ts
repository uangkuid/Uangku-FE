/**
 * Keeps the non-extractable `CryptoKey`s that encrypt what this device remembers. IndexedDB stores a
 * `CryptoKey` as it is (a structured clone), so its bytes never reach JavaScript, devtools or
 * `localStorage`, like a key in the Android Keystore.
 */
export interface DeviceKeyStore {
  get(kid: string): Promise<CryptoKey | null>
  put(kid: string, key: CryptoKey): Promise<void>
  delete(kid: string): Promise<void>
}

const DATABASE = 'uangku-device'
const STORE = 'keys'

/** The browser's store. Every method rejects when IndexedDB is missing or refused. */
export class IndexedDbDeviceKeyStore implements DeviceKeyStore {
  private database: Promise<IDBDatabase> | null = null

  async get(kid: string): Promise<CryptoKey | null> {
    const value = await this.request('readonly', (store) => store.get(kid))
    return value instanceof CryptoKey ? value : null
  }

  async put(kid: string, key: CryptoKey): Promise<void> {
    await this.request('readwrite', (store) => store.put(key, kid))
  }

  async delete(kid: string): Promise<void> {
    await this.request('readwrite', (store) => store.delete(kid))
  }

  private async request<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const database = await this.open()
    return new Promise<T>((resolve, reject) => {
      const request = run(database.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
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
