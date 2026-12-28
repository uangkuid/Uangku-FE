import { cacheKeyring, type OpenCacheKey } from '@/core/crypto/cacheKeyring'
import { keyring } from '@/core/crypto/keyring'
import { checkOwner, currentOwner, type Owner } from '@/core/crypto/ownEnvelopes'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { safeStorage } from '@/core/platform/safeStorage'
import { IndexedDbCacheStore, type CacheStore } from './CacheStore'

/**
 * Says that this device may hold copies, so that without any nothing is opened to delete them, or that
 * those it holds must go. Nothing is kept on a device that cannot keep the mark.
 */
export const OFFLINE_CACHE_MARK = 'uangku.offline-cache'
const IN_USE = '1'
const TO_DELETE = '0'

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
 * and kept only for whom this device can unlock without the server. It is a convenience: a copy that is missing, cannot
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
    if (!this.available || safeStorage.get(OFFLINE_CACHE_MARK) !== IN_USE) return null
    try {
      const owner = currentOwner()
      const held = await this.open(owner, false)
      const sealed = held && (await this.store.get(owner.userId, name))
      if (!sealed) return null
      const copy = await this.unseal<T>(owner, held, name, sealed)
      checkOwner(owner)
      return copy
    } catch {
      return null
    }
  }

  /** Keeps `value` as it is now. The promise never rejects. */
  write(name: string, value: unknown, savedAt = Date.now()): Promise<void> {
    if (!this.available) return Promise.resolve()
    const owner = currentOwner()
    const text = contentsOf(owner, name, { value, savedAt })
    return this.enqueue(() => this.keep(owner, name, async () => ({ text })))
  }

  /**
   * Replaces a copy by what `change` makes of it (null: there is none), or leaves it when that is null.
   * No tab's change gets lost: `change` runs again when another was first. The promise never rejects.
   */
  update<T>(
    name: string,
    change: (saved: SavedCopy<T> | null) => SavedCopy<T> | null,
  ): Promise<void> {
    if (!this.available) return Promise.resolve()
    const owner = currentOwner()
    return this.enqueue(() =>
      this.keep(owner, name, async (held) => {
        const sealed = await this.store.get(owner.userId, name)
        // One that does not open is as good as none.
        const saved = sealed && (await this.unseal<T>(owner, held, name, sealed).catch(() => null))
        const next = change(saved || null)
        return next && { text: contentsOf(owner, name, next), replacing: sealed }
      }),
    )
  }

  /** Deletes the user's copies whose name `matches`. The promise never rejects. */
  remove(matches: (name: string) => boolean): Promise<void> {
    if (!this.available || safeStorage.get(OFFLINE_CACHE_MARK) === null) return Promise.resolve()
    const { userId } = currentOwner()
    return this.enqueue(() => this.store.remove(userId, matches))
  }

  /**
   * Deletes every copy on this device, except those of `userId`. When everything must go but the device
   * refuses, none is used again, and the next call or write tries once more.
   */
  async keepOnly(userId: string | null): Promise<void> {
    const mark = safeStorage.get(OFFLINE_CACHE_MARK)
    if (mark === null) return
    try {
      if (userId && mark !== TO_DELETE) await this.store.keepOnly(userId)
      else await this.deleteAll()
    } catch {
      // The mark stays.
    }
  }

  private async deleteAll(): Promise<void> {
    cacheKeyring.clear()
    safeStorage.set(OFFLINE_CACHE_MARK, TO_DELETE)
    await this.store.keepOnly(null)
    safeStorage.remove(OFFLINE_CACHE_MARK)
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    this.writing = this.writing.then(work).catch(() => undefined)
    return this.writing
  }

  private async unseal<T>(
    owner: Owner,
    held: OpenCacheKey,
    name: string,
    sealed: string,
  ): Promise<SavedCopy<T> | null> {
    const contents = JSON.parse(
      await uangkuCrypto().openCacheChunk(held.key, sealed),
    ) as Partial<Contents>
    const known =
      contents.v === VERSION && contents.userId === owner.userId && contents.name === name
    if (!known || typeof contents.savedAt !== 'number') return null
    return { value: contents.value as T, savedAt: contents.savedAt }
  }

  /**
   * Keeps what `make` returns; with `replacing`, only in the place of that sealed copy. It starts over
   * for as long as another tab was first: giving up would lose the change. Tabs that never stopped
   * writing could keep it waiting, but they write only now and then.
   */
  private async keep(
    owner: Owner,
    name: string,
    make: (held: OpenCacheKey) => Promise<{ text: string; replacing?: string | null } | null>,
  ): Promise<void> {
    for (;;) {
      checkOwner(owner)
      if (!this.available) return
      // Those that could not be deleted go first.
      if (safeStorage.get(OFFLINE_CACHE_MARK) === TO_DELETE) await this.deleteAll()
      safeStorage.set(OFFLINE_CACHE_MARK, IN_USE)
      if (safeStorage.get(OFFLINE_CACHE_MARK) !== IN_USE) return
      const held = await this.open(owner, true)
      const next = held && (await make(held))
      if (!next) return
      const sealed = await uangkuCrypto().sealCacheChunk(held.key, next.text)
      checkOwner(owner)
      if (!this.available) return
      const { replacing } = next
      const result = await this.store.put(owner.userId, name, sealed, held.wrapped, replacing)
      if (result === 'kept') return
      if (result === 'otherKey') cacheKeyring.clear()
    }
  }

  /** The user's cache key; without one, or with one of an earlier password, null or a new one. */
  private open(owner: Owner, create: boolean): Promise<OpenCacheKey | null> {
    const open = async (): Promise<OpenCacheKey | null> => {
      checkOwner(owner)
      const held = cacheKeyring.get()
      if (held) return held
      const library = uangkuCrypto()
      for (;;) {
        checkOwner(owner)
        const wrapped = await this.store.key(owner.userId)
        if (wrapped) {
          const key = await library.openCacheKey(owner.session, wrapped).catch(() => null)
          if (key) return this.hold(owner, { key, wrapped })
        }
        if (!create) return null
        const made = await library.createCacheKey(owner.session)
        const next = { key: made.cacheKey, wrapped: made.wrappedCacheKeyBase64 }
        // Another tab's key is taken, rather than what it has kept being dropped.
        if (await this.store.start(owner.userId, next.wrapped, wrapped)) {
          return this.hold(owner, next)
        }
        next.key.destroy()
      }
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

function contentsOf(owner: Owner, name: string, copy: SavedCopy<unknown>): string {
  const contents: Contents = { v: VERSION, userId: owner.userId, name, ...copy }
  return JSON.stringify(contents)
}

export const offlineCache = new OfflineCache()
