import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FakeOfflineCache } from '@/core/cache/__tests__/fakeOfflineCache'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { useSessionStore } from '@/core/session/sessionStore'
import { user } from '@/features/category/__tests__/fixtures'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { useWalletsStore } from '../wallets'

vi.mock('@/core/cache/OfflineCache', async () => {
  const { fakeOfflineCache } = await import('@/core/cache/__tests__/fakeOfflineCache')
  return { offlineCache: fakeOfflineCache() }
})
const cache = offlineCache as unknown as FakeOfflineCache
const uc = vi.hoisted(() => ({
  getWallets: vi.fn<() => Promise<UserWallet[]>>(),
  renameWallet: vi.fn<() => Promise<void>>(),
}))
vi.mock('@/features/wallet/di', () => ({ walletUseCases: uc }))
vi.mock('@/features/family/di', () => ({}))

const OWN = WALLETS.filter((wallet) => !wallet.family)
const names = () => useWalletsStore().list.map((wallet) => wallet.name)
/** Leaves only what the device keeps, as a reload does. */
function reload() {
  setActivePinia(createPinia())
  useSessionStore().unlock(user('u1'))
}

beforeEach(async () => {
  cache.copies.clear()
  uc.getWallets.mockReset().mockResolvedValue(OWN)
  uc.renameWallet.mockReset().mockResolvedValue()
  reload()
  await useWalletsStore().load()
  await flushPromises()
})

describe('the wallets on this device', () => {
  it('show when the server does not answer, and give way once it does', async () => {
    const online = names()
    reload()
    uc.getWallets.mockRejectedValueOnce(new Error('offline'))
    const store = useWalletsStore()
    await store.load()

    expect(store.status).toBe('ready')
    expect(names()).toEqual(online)
    // Nobody knows whether a wallet that is not among them exists.
    expect(store.complete).toBe(false)
    expect(useSavedCopiesStore()).toMatchObject({ failed: true, since: expect.any(Number) })

    uc.getWallets.mockResolvedValue(OWN.slice(0, 1))
    useSavedCopiesStore().refresh()
    await flushPromises()
    expect(names()).toEqual(online.slice(0, 1))
    expect(store.complete).toBe(true)
    expect(useSavedCopiesStore().since).toBeNull()
  })

  it('show while the server takes its time', async () => {
    reload()
    let answer: (wallets: UserWallet[]) => void = () => {}
    uc.getWallets.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const store = useWalletsStore()
    const loading = store.load()
    expect(store.status).toBe('loading')
    await flushPromises()
    expect([store.status, store.list.length]).toEqual(['ready', OWN.length])

    answer([])
    await loading
    expect(store.list).toEqual([])
  })

  it('follow a change made here, and keep the time of the last read', async () => {
    const { savedAt } = cache.copies.get('wallets')!
    const store = useWalletsStore()
    await store.rename(OWN[0]!.id, 'Dompet')
    store.setBalance(OWN[0]!.id, 7)
    await flushPromises()

    expect(cache.copies.get('wallets')).toMatchObject({
      savedAt,
      value: expect.arrayContaining([expect.objectContaining({ name: 'Dompet', balance: 7 })]),
    })
  })

  it('leave the error to a device without any', async () => {
    cache.copies.clear()
    reload()
    uc.getWallets.mockRejectedValue(new Error('offline'))
    const store = useWalletsStore()
    await store.load()
    expect(store.status).toBe('error')
  })
})
