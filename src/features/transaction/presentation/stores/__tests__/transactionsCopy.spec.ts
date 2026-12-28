import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FakeOfflineCache } from '@/core/cache/__tests__/fakeOfflineCache'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { useSessionStore } from '@/core/session/sessionStore'
import { user } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import type { SavedTransaction } from '@/features/transaction/domain/TransactionRepository'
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
  update: vi.fn<() => Promise<SavedTransaction>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))
const renameSubCategory = vi.hoisted(() => vi.fn<() => Promise<object>>())
vi.mock('@/features/category/di', () => ({ categoryUseCases: { renameSubCategory } }))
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

  it('take only the new name of a renamed subcategory, keeping what another tab added', async () => {
    const coffee = { id: 's1', name: 'Coffee' }
    const row = userTransaction('t1', { subCategory: coffee })
    uc.getTransactions.mockResolvedValue([row])
    await useTransactionsStore().load([2025])
    const copy = cache.copies.get('transactions:2025')!
    // Another tab read since, and found one more.
    cache.copies.set('transactions:2025', {
      value: [row, userTransaction('t9')],
      savedAt: copy.savedAt + 1,
    })

    renameSubCategory.mockResolvedValue({ id: 's1', name: 'Beans' })
    await useCategoriesStore().renameSubCategory(
      { ...coffee, categoryId: 'expense-food', familyId: null },
      'Beans',
    )
    await flushPromises()

    const after = cache.copies.get('transactions:2025')!
    const rows = after.value as UserTransaction[]
    expect(rows.map(({ id }) => id)).toEqual(['t1', 't9'])
    expect(rows[0]!.subCategory?.name).toBe('Beans')
    expect(after.savedAt).toBe(copy.savedAt + 1)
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

  it('do not replace an answer that has every year', async () => {
    await useTransactionsStore().load([2025])
    await reload()
    let refuse: (error: Error) => void = () => {}
    uc.getTransactions
      .mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)))
      .mockResolvedValueOnce([])
    const read = vi.spyOn(cache, 'read')
    let open = () => {}
    const opened = new Promise<void>((resolve) => (open = resolve))
    const saved = structuredClone(cache.copies.get('transactions:2025')!)
    read.mockImplementationOnce(async () => {
      await opened
      return saved
    })
    const store = useTransactionsStore()
    const year = store.load([2025])
    await store.load(['all'])
    open()
    await flushPromises()
    refuse(new Error('offline'))
    await year
    read.mockRestore()

    expect(ids()).toEqual([])
    expect(store.statusOf([2025])).toBe('ready')
  })

  it('have what was moved into a year that was not read', async () => {
    await useTransactionsStore().load([2024, 2025])
    await reload()
    const store = useTransactionsStore()
    await store.load([2025])
    const moved = { ...ROWS[2]!, date: '2024-06-01', revision: 2 }
    uc.update.mockResolvedValue({ transaction: moved, balance: 0 })
    await store.update(ROWS[2]!, moved as never)
    uc.getTransactions.mockImplementation(offline)
    await store.load([2024])
    expect(ids()).toEqual(['t2', 'last', 't1'])

    await reload()
    const later = useTransactionsStore()
    await later.load([2025, 2024])
    expect(ids()).toEqual(['t2', 'last', 't1'])
  })

  it('go once their year is no longer kept', async () => {
    cache.copies.set('transactions:2023', { value: [], savedAt: 1 })
    await useTransactionsStore().load([2025])
    await flushPromises()
    expect(cache.copies.has('transactions:2023')).toBe(false)
    expect(cache.copies.has('transactions:2025')).toBe(true)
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
