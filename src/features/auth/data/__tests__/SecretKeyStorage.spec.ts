import { afterEach, describe, expect, it, vi } from 'vitest'
import { SECRET_KEY_STORAGE_KEY, SecretKeyStorage } from '../local/SecretKeyStorage'

const KEY = 'UANGKU-ABC123-DEF456-GH789-JK012-MN345'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('SecretKeyStorage', () => {
  it('finds the key of the same email, whatever its case', () => {
    const storage = new SecretKeyStorage()
    storage.remember('Budi@Uangku.id', KEY)

    expect(storage.find(' budi@uangku.id')).toBe(KEY)
    expect(storage.find('ani@uangku.id')).toBeNull()
  })

  it("does not forget another account's key", () => {
    const storage = new SecretKeyStorage()
    storage.remember('budi@uangku.id', KEY)

    storage.forget('ani@uangku.id')
    expect(storage.find('budi@uangku.id')).toBe(KEY)

    storage.forget('budi@uangku.id')
    expect(localStorage.getItem(SECRET_KEY_STORAGE_KEY)).toBeNull()
  })

  it('ignores a corrupted entry', () => {
    localStorage.setItem(SECRET_KEY_STORAGE_KEY, '{not json')

    expect(new SecretKeyStorage().find('budi@uangku.id')).toBeNull()
  })

  it('works without storage, as in a private window', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const storage = new SecretKeyStorage()

    expect(() => storage.remember('budi@uangku.id', KEY)).not.toThrow()
    expect(storage.find('budi@uangku.id')).toBeNull()
  })
})
