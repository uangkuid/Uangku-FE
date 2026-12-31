import { afterEach, describe, expect, it } from 'vitest'
import { REMEMBERED_ACCOUNT_KEY, RememberedAccountStorage } from '../local/RememberedAccountStorage'

const ACCOUNT = { userId: 'u1', name: 'Budi', email: 'budi@uangku.id' }

afterEach(() => localStorage.clear())

describe('RememberedAccountStorage', () => {
  it('keeps the last account only, until it is dropped', () => {
    const storage = new RememberedAccountStorage()
    expect(storage.find()).toBeNull()

    storage.keep(ACCOUNT)
    storage.keep({ ...ACCOUNT, userId: 'u2' })
    expect(new RememberedAccountStorage().find()).toEqual({ ...ACCOUNT, userId: 'u2' })

    storage.drop()
    expect(storage.find()).toBeNull()
  })

  it('stores nothing but who the account is', () => {
    new RememberedAccountStorage().keep({ ...ACCOUNT, token: 'secret' } as typeof ACCOUNT)

    expect(localStorage.getItem(REMEMBERED_ACCOUNT_KEY)).not.toContain('secret')
  })

  it.each(['{', 'null', '{"v":2}', '{"v":1,"userId":"u1","name":"Budi"}'])(
    'ignores %s',
    (stored) => {
      localStorage.setItem(REMEMBERED_ACCOUNT_KEY, stored)

      expect(new RememberedAccountStorage().find()).toBeNull()
    },
  )
})
