import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UnlockedSession } from '@uangku/core-crypto'
import { cacheKeyring } from '@/core/crypto/cacheKeyring'
import { keyring } from '@/core/crypto/keyring'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import type { CacheStore, PutResult } from '../CacheStore'
import { HighestRevisions } from '../HighestRevisions'
import { OFFLINE_CACHE_MARK, OfflineCache, type SavedCopy } from '../OfflineCache'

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
  async start(userId: string, wrappedKey: string, replacing: string | null) {
    if ((await this.key(userId)) !== replacing) return false
    for (const row of this.rows.keys()) if (row.startsWith(`${userId}/`)) this.rows.delete(row)
    this.rows.set(`${userId}/`, wrappedKey)
    return true
  }
  async put(
    userId: string,
    name: string,
    sealed: string,
    wrappedKey: string,
    replacing?: string | null,
  ): Promise<PutResult> {
    const row = `${userId}/${name}`
    if (this.rows.get(`${userId}/`) !== wrappedKey) return 'otherKey'
    if (replacing !== undefined && (this.rows.get(row) ?? null) !== replacing) return 'changed'
    this.rows.set(row, sealed)
    return 'kept'
  }
  async remove(userId: string, matches: (name: string) => boolean) {
    for (const row of this.rows.keys()) {
      const [owner, name] = row.split('/') as [string, string]
      if (owner === userId && name && matches(name)) this.rows.delete(row)
    }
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
    await store.start('u1', 'password:other-tab', await store.key('u1'))

    await cache.write('wallets', 'again')
    expect(store.rows.get('u1/')).toBe('password:other-tab')
    expect((await cache.read('wallets'))?.value).toBe('again')
  })

  it('keeps what another tab saved while this one was making a key', async () => {
    const createCacheKey = vi.spyOn(crypto, 'createCacheKey')
    createCacheKey.mockImplementationOnce(async (session) => {
      createCacheKey.mockRestore()
      const made = await crypto.createCacheKey(session)
      await store.start('u1', 'password:other-tab', null)
      await store.put('u1', 'wallets', 'theirs', 'password:other-tab')
      return made
    })
    await newCache().write('categories', 'mine')

    expect(store.rows.get('u1/')).toBe('password:other-tab')
    expect(store.rows.get('u1/wallets')).toBe('theirs')
    expect(store.rows.has('u1/categories')).toBe(true)
  })

  it('changes a copy on top of what another tab made of it', async () => {
    const mine = newCache()
    const theirs = newCache()
    await mine.write('list', ['a'], 1)
    const add = (item: string) => (saved: SavedCopy<string[]> | null) =>
      saved && { ...saved, value: [...saved.value, item] }
    await Promise.all([mine.update('list', add('b')), theirs.update('list', add('c'))])

    const saved = await mine.read<string[]>('list')
    expect([...saved!.value].sort()).toEqual(['a', 'b', 'c'])
    expect(saved!.savedAt).toBe(1)

    await mine.update('none', add('b'))
    expect(await mine.read('none')).toBeNull()
  })

  it('keeps nothing on a device that cannot keep the mark', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('', 'QuotaExceededError')
    })
    await newCache().write('wallets', 'mine')
    set.mockRestore()
    expect(store.rows.size).toBe(0)
  })

  it('uses nothing that had to be deleted and could not be', async () => {
    const cache = newCache()
    await cache.write('wallets', 'mine')
    vi.spyOn(store, 'keepOnly').mockRejectedValueOnce(new Error('refused'))
    await cache.keepOnly(null)
    expect(await cache.read('wallets')).toBeNull()

    // Trusted again before it went: it goes all the same.
    await cache.keepOnly('u1')
    expect(store.rows.size).toBe(0)
  })

  it('deletes the copies with a name, and not the key', async () => {
    const cache = newCache()
    await cache.write('transactions:2024', [])
    await cache.write('wallets', 'mine')
    await cache.remove((name) => name.startsWith('transactions:'))
    expect([...store.rows.keys()]).toEqual(['u1/', 'u1/wallets'])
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
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const restored = async () => {
    await vi.runAllTimersAsync()
    reload()
    unlock('u1')
    const after = new HighestRevisions('revisions', newCache())
    await after.restore()
    return after
  }

  it('still refuses an older revision after a reload', async () => {
    const before = new HighestRevisions('revisions', newCache())
    before.prove('w1', 3)
    before.prove('w2', 1)
    expect([before.raise('w1', 2), before.raise('w1', 3)]).toEqual([false, true])

    const after = await restored()
    expect(after.has('w2')).toBe(true)
    expect([after.raise('w1', 2), after.raise('w1', 3)]).toEqual([false, true])
  })

  it('forgets a revision that nothing proved', async () => {
    const before = new HighestRevisions('revisions', newCache())
    before.prove('w1', 3)
    before.raise('w1', 999)
    expect(before.raise('w1', 4)).toBe(false)

    expect((await restored()).raise('w1', 4)).toBe(true)
  })

  it('keeps the highest that any tab has proven', async () => {
    const mine = new HighestRevisions('revisions', newCache())
    const theirs = new HighestRevisions('revisions', newCache())
    await Promise.all([mine.restore(), theirs.restore()])
    mine.prove('w1', 5)
    mine.prove('w2', 1)
    theirs.prove('w1', 4)
    theirs.prove('w3', 2)

    const after = await restored()
    expect([after.raise('w1', 4), after.raise('w3', 1), after.has('w2')]).toEqual([
      false,
      false,
      true,
    ])
  })

  it('keeps a proven revision however often another tab is first', async () => {
    const theirs = newCache()
    await theirs.write('revisions', [['w0', 0]])
    const put = store.put.bind(store)
    let conflicts = 0
    const spy = vi.spyOn(store, 'put').mockImplementation(async (...args) => {
      if (conflicts < 10) {
        conflicts++
        const [userId, name, , wrappedKey] = args
        const contents = { v: 1, userId, name, savedAt: 1, value: [['w0', conflicts]] }
        const sealed = await crypto.sealCacheChunk(
          cacheKeyring.get()!.key as never,
          JSON.stringify(contents),
        )
        await put(userId, name, sealed, wrappedKey)
      }
      return put(...args)
    })
    new HighestRevisions('revisions', newCache()).prove('w1', 5)

    const after = await restored()
    spy.mockRestore()
    expect(conflicts).toBe(10)
    expect([after.raise('w1', 4), after.raise('w0', 9)]).toEqual([false, false])
  })

  it('does not save them for another account', async () => {
    const cache = newCache()
    const revisions = new HighestRevisions('revisions', cache)
    revisions.prove('w3', 1)
    unlock('u2')
    cache.trustedUser = () => 'u2'
    await vi.runAllTimersAsync()
    expect(store.rows.size).toBe(0)
  })
})
