import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FakeOfflineCache } from '@/core/cache/__tests__/fakeOfflineCache'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { useSessionStore } from '@/core/session/sessionStore'
import { user } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { useTransactionsStore } from '../transactions'

vi.mock('@/core/cache/OfflineCache', async () => {
  const { fakeOfflineCache } = await import('@/core/cache/__tests__/fakeOfflineCache')
  return { offlineCache: fakeOfflineCache() }
})
const cache = offlineCache as unknown as FakeOfflineCache
const uc = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  remove: vi.fn<() => Promise<number>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))
vi.mock('@/features/category/di', () => ({ categoryUseCases: {} }))
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: {
    getWallets: async () => WALLETS.filter((wallet) => !wallet.family),
    readBalance: async () => {
      throw new Error('offline')
    },
  },
}))
vi.mock('@/features/family/di', () => ({}))

const ROWS = [
  userTransaction('old', { date: '2023-05-01' }),
  userTransaction('last', { date: '2024-12-30' }),
  userTransaction('t1', { date: '2025-01-01' }),
  userTransaction('t2', { date: '2025-03-01' }),
]
const offline = async () => {
  throw new Error('offline')
}
const ids = () => useTransactionsStore().entries.map((entry) => entry.id)
async function reload() {
  setActivePinia(createPinia())
  useSessionStore().unlock(user('orata'))
  await useWalletsStore().load()
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 5, 1) })
  cache.copies.clear()
  uc.getTransactions
    .mockReset()
    .mockImplementation(async (from, to) => ROWS.filter(({ date }) => date >= from && date <= to))
  uc.remove.mockReset().mockResolvedValue(0)
  await reload()
})
afterEach(() => vi.useRealTimers())

describe('the transactions on this device', () => {
  it('show without the server for the years it has, and give way to its answer', async () => {
    await useTransactionsStore().load([2025, 2024])
    await reload()
    const online = uc.getTransactions.getMockImplementation()!
    uc.getTransactions.mockImplementation(offline)
    const store = useTransactionsStore()
    await store.load([2025, 2024, 2023])

    expect(ids()).toEqual(['t2', 't1', 'last'])
    expect([store.statusOf([2025, 2024]), store.statusOf([2023])]).toEqual(['ready', 'error'])
    expect(useSavedCopiesStore().failed).toBe(true)

    uc.getTransactions.mockImplementation(online)
    useSavedCopiesStore().refresh()
    await flushPromises()
    expect(ids()).toEqual(['t2', 't1', 'last', 'old'])
    expect(useSavedCopiesStore().since).toBeNull()
  })

  it('come from everything too, when that was read', async () => {
    await useTransactionsStore().load(['all'])
    expect([...cache.copies.keys()].filter((name) => name.startsWith('transactions'))).toEqual([
      'transactions:2025',
      'transactions:2024',
    ])
    await reload()
    uc.getTransactions.mockImplementation(offline)
    const store = useTransactionsStore()
    await store.load([2025])
    expect(ids()).toEqual(['t2', 't1'])

    uc.getTransactions.mockResolvedValue([ROWS[3]!])
    await store.load(['all'])
    expect(ids()).toEqual(['t2'])
    expect(useSavedCopiesStore().since).toBeNull()
  })

  it('follow a change that went through, and not one in doubt', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    const saved = () =>
      (cache.copies.get('transactions:2025')!.value as UserTransaction[]).map(({ id }) => id)
    await store.remove(ROWS[2]!)
    expect(saved()).toEqual(['t2'])

    uc.getTransactions.mockImplementation(offline)
    uc.remove.mockRejectedValueOnce(new Error('offline'))
    await expect(store.remove(ROWS[3]!)).rejects.toThrow('offline')
    await flushPromises()
    expect(store.outOfDate).toBe(true)
    expect(saved()).toEqual(['t2'])
  })

  it('leave a year that has begun since empty, as of the last answer', async () => {
    await useTransactionsStore().load([2025])
    vi.setSystemTime(new Date(2026, 0, 2))
    await reload()
    uc.getTransactions.mockImplementation(offline)
    const store = useTransactionsStore()
    await store.load([2026])

    expect(store.statusOf([2026])).toBe('ready')
    expect(useSavedCopiesStore().since).toBe(new Date(2025, 5, 1).getTime())
  })

  it('do not bring back what was deleted while they were opened', async () => {
    await useTransactionsStore().load([2025])
    await reload()
    let answer: (rows: UserTransaction[]) => void = () => {}
    uc.getTransactions.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const store = useTransactionsStore()
    const loading = store.load([2025])
    await store.remove(ROWS[2]!)
    await flushPromises()
    expect(ids()).toEqual([])

    answer([])
    await loading
    expect(store.statusOf([2025])).toBe('ready')
  })
})
