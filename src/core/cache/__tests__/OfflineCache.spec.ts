import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UnlockedSession } from '@uangku/core-crypto'
import { cacheKeyring } from '@/core/crypto/cacheKeyring'
import { keyring } from '@/core/crypto/keyring'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import type { CacheStore } from '../CacheStore'
import { HighestRevisions } from '../HighestRevisions'
import { OFFLINE_CACHE_MARK, OfflineCache } from '../OfflineCache'

/** A cache key wrapped as `<password>:<number>` opens only in a session of that password. */
const crypto = vi.hoisted(() => {
  let made = 0
  const keyOf = (wrapped: string) => {
    const key = { wrapped, isDestroyed: false, destroy: () => void (key.isDestroyed = true) }
    return key
  }
  type Key = ReturnType<typeof keyOf>
  const alive = (key: Key) => {
    if (key.isDestroyed) throw new Error('destroyed')
  }
  return {
    createCacheKey: async (session: { password: string }) => {
      const wrapped = `${session.password}:${++made}`
      return { cacheKey: keyOf(wrapped), wrappedCacheKeyBase64: wrapped }
    },
    openCacheKey: async (session: { password: string }, wrapped: string) => {
      if (!wrapped.startsWith(`${session.password}:`)) throw new Error('INTEGRITY_CHECK_FAILURE')
      return keyOf(wrapped)
    },
    sealCacheChunk: async (key: Key, text: string) => {
      alive(key)
      return `${key.wrapped}~${text}`
    },
    openCacheChunk: async (key: Key, sealed: string) => {
      alive(key)
      if (!sealed.startsWith(`${key.wrapped}~`)) throw new Error('INTEGRITY_CHECK_FAILURE')
      return sealed.slice(key.wrapped.length + 1)
    },
  }
})
vi.mock('@/core/crypto/uangkuCrypto', () => ({ uangkuCrypto: () => crypto }))

class MemoryStore implements CacheStore {
  readonly rows = new Map<string, string>()

  async key(userId: string) {
    return this.get(userId, '')
  }
  async get(userId: string, name: string) {
    return this.rows.get(`${userId}/${name}`) ?? null
  }
  async start(userId: string, wrappedKey: string) {
    for (const row of this.rows.keys()) if (row.startsWith(`${userId}/`)) this.rows.delete(row)
    this.rows.set(`${userId}/`, wrappedKey)
  }
  async put(userId: string, name: string, sealed: string, wrappedKey: string) {
    if (this.rows.get(`${userId}/`) !== wrappedKey) return false
    this.rows.set(`${userId}/${name}`, sealed)
    return true
  }
  async keepOnly(userId: string | null) {
    for (const row of this.rows.keys()) if (!row.startsWith(`${userId}/`)) this.rows.delete(row)
  }
}

function unlock(userId: string, password = 'password') {
  const session = { password, isDestroyed: false, destroy: () => void (session.isDestroyed = true) }
  keyring.set(session as unknown as UnlockedSession, userId)
}

let store: MemoryStore
const newCache = (trusted: string | null = 'u1') => {
  const cache = new OfflineCache(store)
  cache.trustedUser = () => trusted
  return cache
}
/** As after a reload: nothing is left in memory. */
const reload = () => keyring.clear()

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
  keyring.clear()
  store = new MemoryStore()
  unlock('u1')
})

describe('OfflineCache', () => {
  it('opens a copy after a reload, with when it was saved', async () => {
    await newCache().write('wallets', [{ id: 'w1' }], 123)
    reload()
    unlock('u1')

    expect(await newCache().read('wallets')).toEqual({ value: [{ id: 'w1' }], savedAt: 123 })
    expect(await newCache().read('categories')).toBeNull()
  })

  it('keeps the value as it was when it was written, and the last one', async () => {
    const cache = newCache()
    const wallets = [{ balance: 1 }]
    const first = cache.write('wallets', wallets)
    wallets[0]!.balance = 2
    await first
    expect((await cache.read('wallets'))?.value).toEqual([{ balance: 1 }])

    void cache.write('wallets', 'older')
    await cache.write('wallets', 'newer')
    expect((await cache.read('wallets'))?.value).toBe('newer')
  })

  it.each([
    ['offline mode is off', () => localStorage.removeItem(OFFLINE_PREVIEW_KEY), 'u1'],
    ['the device is not trusted', () => {}, null],
    ['it is trusted for another account', () => {}, 'u2'],
    ['the keys are locked', () => keyring.clear(), 'u1'],
  ])('keeps and shows nothing when %s', async (_, change, trusted) => {
    await newCache().write('wallets', 'mine')
    const before = new Map(store.rows)
    change()

    const cache = newCache(trusted)
    await cache.write('wallets', 'changed')
    expect(store.rows).toEqual(before)
    expect(await cache.read('wallets')).toBeNull()
  })

  it('refuses a copy that was put in the place of another', async () => {
    const cache = newCache()
    await cache.write('transactions:2025', ['old'])
    store.rows.set('u1/transactions:2026', store.rows.get('u1/transactions:2025')!)

    expect(await cache.read('transactions:2026')).toBeNull()
  })

  it('starts over when the password changed', async () => {
    await newCache().write('wallets', 'before')
    unlock('u1', 'another')
    const cache = newCache()
    expect(await cache.read('wallets')).toBeNull()

    await cache.write('categories', 'after')
    expect(store.rows.has('u1/wallets')).toBe(false)
    expect((await cache.read('categories'))?.value).toBe('after')
  })

  it('takes the key that another tab made meanwhile', async () => {
    const cache = newCache()
    await cache.write('wallets', 'mine')
    await store.start('u1', 'password:other-tab')

    await cache.write('wallets', 'again')
    expect(store.rows.get('u1/')).toBe('password:other-tab')
    expect((await cache.read('wallets'))?.value).toBe('again')
  })

  it('writes nothing for a user who has gone by the time it is sealed', async () => {
    const cache = newCache()
    const writing = cache.write('wallets', 'mine')
    unlock('u2')
    await writing

    expect(store.rows.size).toBe(0)
  })

  it('wipes the open key with the session', async () => {
    await newCache().write('wallets', 'mine')
    const { key } = cacheKeyring.get()!
    keyring.clear()

    expect(key.isDestroyed).toBe(true)
    expect(cacheKeyring.get()).toBeNull()
  })

  it("deletes everyone else's copies, and does nothing where there are none", async () => {
    const keepOnly = vi.spyOn(store, 'keepOnly')
    const cache = newCache()
    await cache.keepOnly(null)
    expect(keepOnly).not.toHaveBeenCalled()

    await cache.write('wallets', 'mine')
    store.rows.set('u2/wallets', 'theirs')
    await cache.keepOnly('u1')
    expect([...store.rows.keys()]).toEqual(['u1/', 'u1/wallets'])

    await cache.keepOnly(null)
    expect(store.rows.size).toBe(0)
    expect(localStorage.getItem(OFFLINE_CACHE_MARK)).toBeNull()
  })

  it('is only without a copy when the device refuses', async () => {
    vi.spyOn(store, 'put').mockRejectedValue(new DOMException('', 'QuotaExceededError'))
    const cache = newCache()
    await expect(cache.write('wallets', 'mine')).resolves.toBeUndefined()

    vi.spyOn(store, 'get').mockRejectedValue(new Error('refused'))
    await expect(cache.read('wallets')).resolves.toBeNull()
  })
})

describe('HighestRevisions', () => {
  it('still refuses an older revision after a reload', async () => {
    vi.useFakeTimers()
    const before = new HighestRevisions('revisions', newCache())
    expect([before.raise('w1', 3), before.raise('w1', 2), before.raise('w2', 1)]).toEqual([
      true,
      false,
      true,
    ])
    await vi.runAllTimersAsync()
    vi.useRealTimers()
    reload()
    unlock('u1')

    const after = new HighestRevisions('revisions', newCache())
    await after.restore()
    expect(after.has('w2')).toBe(true)
    expect(after.raise('w1', 2)).toBe(false)
    expect(after.raise('w1', 3)).toBe(true)
  })

  it("does not lower another tab's, nor save them for another account", async () => {
    vi.useFakeTimers()
    const cache = newCache()
    await cache.write('revisions', [['w1', 5]])
    const revisions = new HighestRevisions('revisions', cache)
    revisions.raise('w1', 4)
    revisions.raise('w2', 1)
    await vi.runAllTimersAsync()
    expect((await cache.read('revisions'))?.value).toEqual([
      ['w1', 5],
      ['w2', 1],
    ])

    revisions.raise('w3', 1)
    unlock('u2')
    cache.trustedUser = () => 'u2'
    await vi.runAllTimersAsync()
    vi.useRealTimers()
    expect(await cache.read('revisions')).toBeNull()
  })
})
