import { cacheKeyring, type OpenCacheKey } from '@/core/crypto/cacheKeyring'
import { keyring } from '@/core/crypto/keyring'
import { checkOwner, currentOwner, type Owner } from '@/core/crypto/ownEnvelopes'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { safeStorage } from '@/core/platform/safeStorage'
import { IndexedDbCacheStore, type CacheStore } from './CacheStore'

/** Says that this device may hold copies, so that without any nothing is opened to delete them. */
export const OFFLINE_CACHE_MARK = 'uangku.offline-cache'

/** Raise it when the shape of a copy changes: older ones are then ignored. */
const VERSION = 1

export interface SavedCopy<T> {
  value: T
  /** When the server last confirmed it (epoch milliseconds). */
  savedAt: number
}

/** The seal says nothing about what it holds, so the contents do, and are checked. */
interface Contents extends SavedCopy<unknown> {
  v: number
  userId: string
  name: string
}

/**
 * Copies of what the server answered, for the screens to show without a connection
 * (`docs/offline-mode-plan.md` §5.3). They are sealed with a key that only the user's own keys open,
 * and kept only on a device that this user trusts. It is a convenience: a copy that is missing, cannot
 * be kept or does not open is never an error, only no copy.
 */
export class OfflineCache {
  /** Whose data this device may keep; the app sets it (`wireOfflineCache`). */
  trustedUser: () => string | null = () => null

  /** One at a time, so that no two calls make a key, and later writes of a copy stay the last. */
  private opening: Promise<unknown> = Promise.resolve()
  private writing: Promise<void> = Promise.resolve()

  constructor(private readonly store: CacheStore = new IndexedDbCacheStore()) {}

  /** Whether copies are kept for the user who is unlocked now. */
  get available(): boolean {
    return offlineModeEnabled() && keyring.isUnlocked && this.trustedUser() === keyring.userId
  }

  async read<T>(name: string): Promise<SavedCopy<T> | null> {
    if (!this.available) return null
    try {
      const owner = currentOwner()
      const held = await this.open(owner, false)
      const sealed = held && (await this.store.get(owner.userId, name))
      if (!sealed) return null
      const contents = JSON.parse(
        await uangkuCrypto().openCacheChunk(held.key, sealed),
      ) as Partial<Contents>
      checkOwner(owner)
      const known =
        contents.v === VERSION && contents.userId === owner.userId && contents.name === name
      if (!known || typeof contents.savedAt !== 'number') return null
      return { value: contents.value as T, savedAt: contents.savedAt }
    } catch {
      return null
    }
  }

  /** Keeps `value` as it is now. The promise never rejects. */
  write(name: string, value: unknown, savedAt = Date.now()): Promise<void> {
    if (!this.available) return Promise.resolve()
    const owner = currentOwner()
    const contents: Contents = { v: VERSION, userId: owner.userId, name, savedAt, value }
    const text = JSON.stringify(contents)
    this.writing = this.writing.then(() => this.keep(owner, name, text)).catch(() => undefined)
    return this.writing
  }

  /** Deletes every copy on this device, except those of `userId`. */
  async keepOnly(userId: string | null): Promise<void> {
    if (safeStorage.get(OFFLINE_CACHE_MARK) === null) return
    if (!userId) cacheKeyring.clear()
    try {
      await this.store.keepOnly(userId)
      if (!userId) safeStorage.remove(OFFLINE_CACHE_MARK)
    } catch {
      // The mark stays, so the next call tries again.
    }
  }

  private async keep(owner: Owner, name: string, text: string): Promise<void> {
    // Twice, since another tab may have replaced the key, or deleted everything.
    for (let attempt = 1; attempt <= 2; attempt++) {
      checkOwner(owner)
      if (!this.available) return
      safeStorage.set(OFFLINE_CACHE_MARK, '1')
      const held = await this.open(owner, true)
      if (!held) return
      const sealed = await uangkuCrypto().sealCacheChunk(held.key, text)
      checkOwner(owner)
      if (!this.available) return
      if (await this.store.put(owner.userId, name, sealed, held.wrapped)) return
      cacheKeyring.clear()
    }
  }

  /** The user's cache key; without one, or with one of an earlier password, null or a new one. */
  private open(owner: Owner, create: boolean): Promise<OpenCacheKey | null> {
    const open = async (): Promise<OpenCacheKey | null> => {
      checkOwner(owner)
      const held = cacheKeyring.get()
      if (held) return held
      const library = uangkuCrypto()
      const wrapped = await this.store.key(owner.userId)
      if (wrapped) {
        const key = await library.openCacheKey(owner.session, wrapped).catch(() => null)
        if (key) return this.hold(owner, { key, wrapped })
      }
      if (!create) return null
      const made = await library.createCacheKey(owner.session)
      const next = this.hold(owner, { key: made.cacheKey, wrapped: made.wrappedCacheKeyBase64 })
      await this.store.start(owner.userId, next.wrapped)
      return next
    }
    const request = this.opening.then(open)
    this.opening = request.catch(() => undefined)
    return request
  }

  private hold(owner: Owner, next: OpenCacheKey): OpenCacheKey {
    try {
      checkOwner(owner)
    } catch (error) {
      next.key.destroy()
      throw error
    }
    cacheKeyring.set(next)
    return next
  }
}

export const offlineCache = new OfflineCache()
