import { afterEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import type { DeviceKeyStore } from '../local/DeviceKeyStore'
import { SECRET_KEY_STORAGE_KEY, SecretKeyStorage } from '../local/SecretKeyStorage'

const KEY = 'UANGKU-ABC123-DEF456-GH789-JK012-MN345'

/** IndexedDB's stand-in: jsdom has none. */
function memoryKeys() {
  const keys = new Map<string, CryptoKey>()
  const store: DeviceKeyStore = {
    get: async (kid) => keys.get(kid) ?? null,
    put: async (kid, key) => {
      keys.set(kid, key)
    },
    delete: async (kid) => {
      keys.delete(kid)
    },
  }
  return { keys, store }
}

function stored() {
  return JSON.parse(localStorage.getItem(SECRET_KEY_STORAGE_KEY) ?? 'null')
}

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('SecretKeyStorage', () => {
  it('keeps only ciphertext in localStorage, under a non-extractable device key', async () => {
    const { keys, store } = memoryKeys()
    const storage = new SecretKeyStorage(store)

    await storage.remember('Budi@Uangku.id', KEY)

    const raw = localStorage.getItem(SECRET_KEY_STORAGE_KEY)!
    expect(raw).not.toContain(KEY)
    expect(stored()).toMatchObject({ v: 1, email: 'budi@uangku.id', enc: 'A256GCM' })
    const [deviceKey] = keys.values()
    expect(deviceKey!.extractable).toBe(false)
    expect(keys.has(stored().kid)).toBe(true)
  })

  it('asks about offline use only for a key saved before offline mode', async () => {
    const storage = new SecretKeyStorage(memoryKeys().store)
    await storage.remember('budi@uangku.id', KEY)
    expect(storage.offlineUse('budi@uangku.id')).toBeNull()

    storage.setOfflineUse('ani@uangku.id', true)
    expect(storage.offlineUse('budi@uangku.id')).toBeNull()
    storage.setOfflineUse('Budi@uangku.id', false)
    expect(storage.offlineUse('budi@uangku.id')).toBe(false)
    await expect(storage.find('budi@uangku.id')).resolves.toBe(KEY)

    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    await storage.remember('budi@uangku.id', KEY)
    expect(storage.offlineUse('budi@uangku.id')).toBe(true)
  })

  it('does not take encrypting an old plain entry for an answer', async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    localStorage.setItem(
      SECRET_KEY_STORAGE_KEY,
      JSON.stringify({ email: 'budi@uangku.id', secretKey: KEY }),
    )
    const storage = new SecretKeyStorage(memoryKeys().store)

    await expect(storage.find('budi@uangku.id')).resolves.toBe(KEY)
    expect(stored().v).toBe(1)
    expect(storage.offlineUse('budi@uangku.id')).toBeNull()
  })

  it('finds the key of the same email, whatever its case', async () => {
    const storage = new SecretKeyStorage(memoryKeys().store)
    await storage.remember('Budi@Uangku.id', KEY)

    expect(storage.has(' budi@uangku.id')).toBe(true)
    await expect(storage.find(' budi@uangku.id')).resolves.toBe(KEY)
    expect(storage.has('ani@uangku.id')).toBe(false)
    await expect(storage.find('ani@uangku.id')).resolves.toBeNull()
  })

  it('replaces the previous key and drops its device key', async () => {
    const { keys, store } = memoryKeys()
    const storage = new SecretKeyStorage(store)
    await storage.remember('budi@uangku.id', KEY)
    const first = stored().kid

    await storage.remember('ani@uangku.id', KEY)

    expect(keys.has(first)).toBe(false)
    expect(keys.size).toBe(1)
    expect(storage.has('budi@uangku.id')).toBe(false)
  })

  it("does not forget another account's key", async () => {
    const { keys, store } = memoryKeys()
    const storage = new SecretKeyStorage(store)
    await storage.remember('budi@uangku.id', KEY)

    await storage.forget('ani@uangku.id')
    await expect(storage.find('budi@uangku.id')).resolves.toBe(KEY)

    await storage.forget('budi@uangku.id')
    expect(localStorage.getItem(SECRET_KEY_STORAGE_KEY)).toBeNull()
    expect(keys.size).toBe(0)
  })

  it('forgets an entry whose device key is gone, as after clearing site data', async () => {
    const { keys, store } = memoryKeys()
    const storage = new SecretKeyStorage(store)
    await storage.remember('budi@uangku.id', KEY)
    keys.clear()

    await expect(storage.find('budi@uangku.id')).resolves.toBeNull()
    expect(storage.has('budi@uangku.id')).toBe(false)
  })

  it('does not open an entry moved to another email', async () => {
    const storage = new SecretKeyStorage(memoryKeys().store)
    await storage.remember('budi@uangku.id', KEY)
    localStorage.setItem(
      SECRET_KEY_STORAGE_KEY,
      JSON.stringify({ ...stored(), email: 'ani@uangku.id' }),
    )

    await expect(storage.find('ani@uangku.id')).resolves.toBeNull()
  })

  it('encrypts a key stored as text by the first version', async () => {
    const storage = new SecretKeyStorage(memoryKeys().store)
    localStorage.setItem(
      SECRET_KEY_STORAGE_KEY,
      JSON.stringify({ email: 'budi@uangku.id', secretKey: KEY }),
    )

    await expect(storage.find('budi@uangku.id')).resolves.toBe(KEY)
    expect(localStorage.getItem(SECRET_KEY_STORAGE_KEY)).not.toContain(KEY)
    await expect(storage.find('budi@uangku.id')).resolves.toBe(KEY)
  })

  it('stores nothing when the device cannot keep a key, as in a private window', async () => {
    const failing: DeviceKeyStore = {
      get: async () => null,
      put: () => Promise.reject(new DOMException('denied', 'InvalidStateError')),
      delete: () => Promise.reject(new DOMException('denied', 'InvalidStateError')),
    }
    const storage = new SecretKeyStorage(failing)

    await expect(storage.remember('budi@uangku.id', KEY)).resolves.toBeUndefined()
    expect(localStorage.getItem(SECRET_KEY_STORAGE_KEY)).toBeNull()
  })

  it('ignores a corrupted entry', async () => {
    localStorage.setItem(SECRET_KEY_STORAGE_KEY, '{not json')

    await expect(
      new SecretKeyStorage(memoryKeys().store).find('budi@uangku.id'),
    ).resolves.toBeNull()
  })

  it('works without localStorage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const { keys, store } = memoryKeys()
    const storage = new SecretKeyStorage(store)

    await expect(storage.remember('budi@uangku.id', KEY)).resolves.toBeUndefined()
    await expect(storage.find('budi@uangku.id')).resolves.toBeNull()
    expect(keys.size).toBe(0)
  })
})
