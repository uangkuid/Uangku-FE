import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@/core/model'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import { OFFLINE_VAULT_KEY, OfflineVault } from '../local/OfflineVault'

const DAY = 24 * 60 * 60 * 1000
const USER: User = {
  id: 'u1',
  name: 'Budi',
  email: 'Budi@Uangku.id',
  avatar: 'https://files/a.jpg',
  isPinEnabled: false,
  family: null,
}
const KEYS = {
  salt: 'SALT',
  iterations: 600000,
  publicKey: 'PUB',
  wrappedPrivateKey: 'WRAPPED',
  signPublicKey: 'SIGN_PUB',
  wrappedSignPrivateKey: 'SIGN_WRAPPED',
}

const vault = new OfflineVault()

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T00:00:00Z') })
  localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
})

afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

describe('OfflineVault', () => {
  it('keeps what the device unlocks with, without the photo', () => {
    vault.keep(USER, KEYS)

    expect(vault.access()).toEqual({ state: 'ready', user: { ...USER, avatar: null } })
    expect(vault.find(' budi@uangku.id ')).toMatchObject(KEYS)
    expect(vault.find('someone@else.id')).toBeNull()
  })

  it('expires 30 days after the server was last reached', () => {
    vault.keep(USER, KEYS)

    vi.advanceTimersByTime(20 * DAY)
    vault.recordContact(USER)
    vi.advanceTimersByTime(30 * DAY)
    expect(vault.access().state).toBe('ready')

    vi.advanceTimersByTime(1000)
    expect(vault.access()).toEqual({ state: 'expired' })
    expect(vault.find('budi@uangku.id')).toBeNull()
  })

  it('does not count a contact of another account', () => {
    vault.keep(USER, KEYS)
    vi.advanceTimersByTime(31 * DAY)

    vault.recordContact({ ...USER, id: 'u2' })

    expect(vault.access().state).toBe('expired')
  })

  it('leaves nothing behind once it is dropped', () => {
    vault.keep(USER, KEYS)

    vault.drop()

    expect(vault.access()).toEqual({ state: 'none' })
    expect(localStorage.getItem(OFFLINE_VAULT_KEY)).toBeNull()
  })

  it('is for the account that signed in last', () => {
    vault.keep(USER, KEYS)

    vault.keep({ ...USER, id: 'u2', email: 'ani@uangku.id' }, KEYS)

    expect(vault.find('budi@uangku.id')).toBeNull()
    expect(vault.access()).toMatchObject({ state: 'ready', user: { id: 'u2' } })
  })

  it('ignores an entry that is not one', () => {
    for (const entry of ['{not json', '{"v":2}', '{"v":1,"email":"a","vault":{"user":{}}}']) {
      localStorage.setItem(OFFLINE_VAULT_KEY, entry)
      expect(vault.access()).toEqual({ state: 'none' })
    }
  })

  it.each([
    ['a sign-out', () => vault.drop()],
    ['another account', () => vault.keep({ ...USER, id: 'u2', email: 'ani@uangku.id' }, KEYS)],
  ])('is emptied by %s while offline mode is off', (_what, act) => {
    vault.keep(USER, KEYS)
    localStorage.removeItem(OFFLINE_PREVIEW_KEY)

    act()

    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    expect(vault.access()).toEqual({ state: 'none' })
  })

  it("leaves another user's keys when one is named", () => {
    vault.keep(USER, KEYS)

    vault.drop('u2')
    expect(vault.access().state).toBe('ready')
    vault.drop('u1')
    expect(vault.access().state).toBe('none')
  })

  it('does nothing while offline mode is off', () => {
    vault.keep(USER, KEYS)
    localStorage.removeItem(OFFLINE_PREVIEW_KEY)

    expect(vault.access()).toEqual({ state: 'none' })
    expect(vault.find('budi@uangku.id')).toBeNull()

    localStorage.clear()
    vault.keep(USER, KEYS)
    expect(localStorage.getItem(OFFLINE_VAULT_KEY)).toBeNull()
  })
})
