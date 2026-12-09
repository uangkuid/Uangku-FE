import type { MemberKeyDto } from '../remote/dto'

/**
 * A rotation's candidate key as saved on the device (core lib `docs/core_crypto.md`, "Simpan kandidat
 * sebelum mengunggah apa pun"). Nothing in it is secret: the candidate's private key only exists
 * inside the wraps, and the admin opens their own wrap (`memberKeys` of their user id) to get it back.
 */
export interface RotationCandidate {
  familyId: string
  keyVersion: number
  publicKey: string
  /** Every wrap made for this version, the admin's own included. */
  memberKeys: MemberKeyDto[]
}

/**
 * One candidate per account and family. It is saved right after `rotateFamilyKey` and before the
 * first record is uploaded, reused for every later try at that version (after a 409, a timeout, an
 * abort, an expiry or a reload), and deleted only once that version (or a newer one) is current.
 */
export interface RotationCandidateStore {
  get(ownerId: string, familyId: string): Promise<RotationCandidate | null>
  put(ownerId: string, candidate: RotationCandidate): Promise<void>
  delete(ownerId: string, familyId: string): Promise<void>
  /**
   * Deletes the saved candidate only if it is for `keyVersion` or older, reading and deleting in one
   * step, so a successor another tab saved meanwhile is kept.
   */
  deleteUpTo(ownerId: string, familyId: string, keyVersion: number): Promise<void>
}

const DATABASE = 'uangku-family'
const STORE = 'rotation-candidates'

const keyOf = (ownerId: string, familyId: string) => `${ownerId}:${familyId}`

/**
 * IndexedDB, like `DeviceKeyStore`: it survives a reload and a closed tab. Every method rejects when
 * IndexedDB is missing or refused, so a rotation never starts on a device that could not keep its
 * candidate.
 */
export class IndexedDbRotationCandidateStore implements RotationCandidateStore {
  private database: Promise<IDBDatabase> | null = null

  async get(ownerId: string, familyId: string): Promise<RotationCandidate | null> {
    const value: unknown = await this.request('readonly', (store) =>
      store.get(keyOf(ownerId, familyId)),
    )
    return isCandidate(value) && value.familyId === familyId ? value : null
  }

  async put(ownerId: string, candidate: RotationCandidate): Promise<void> {
    const plain: RotationCandidate = {
      familyId: candidate.familyId,
      keyVersion: candidate.keyVersion,
      publicKey: candidate.publicKey,
      memberKeys: candidate.memberKeys.map((key) => ({ ...key })),
    }
    await this.request('readwrite', (store) => store.put(plain, keyOf(ownerId, candidate.familyId)))
  }

  async delete(ownerId: string, familyId: string): Promise<void> {
    await this.request('readwrite', (store) => store.delete(keyOf(ownerId, familyId)))
  }

  async deleteUpTo(ownerId: string, familyId: string, keyVersion: number): Promise<void> {
    const database = await this.open()
    await new Promise<void>((resolve, reject) => {
      // One readwrite transaction: IndexedDB runs no other write to this store in between.
      const transaction = database.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      const key = keyOf(ownerId, familyId)
      const read = store.get(key)
      read.onsuccess = () => {
        const saved: unknown = read.result
        if (isCandidate(saved) && saved.keyVersion <= keyVersion) store.delete(key)
      }
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? read.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'))
    })
  }

  private async request<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const database = await this.open()
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode)
      const request = run(transaction.objectStore(STORE))
      // A write counts once it is durable, not when the request is queued.
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error ?? request.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'))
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

function isCandidate(value: unknown): value is RotationCandidate {
  const candidate = value as Partial<RotationCandidate> | null
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof candidate.familyId === 'string' &&
    Number.isSafeInteger(candidate.keyVersion) &&
    typeof candidate.publicKey === 'string' &&
    Array.isArray(candidate.memberKeys) &&
    candidate.memberKeys.every(
      (key) =>
        typeof key?.user_id === 'string' &&
        typeof key.wrapped_private_key === 'string' &&
        typeof key.recipient_public_key === 'string',
    )
  )
}
