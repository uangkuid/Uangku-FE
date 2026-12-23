import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { ApiError } from '@/core/network/ApiError'
import { useSessionStore } from '@/core/session/sessionStore'
import { user } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { scopesOf, useTransactionsStore } from '../transactions'

const uc = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  remove: vi.fn<() => Promise<number>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))
vi.mock('@/features/category/di', () => ({ categoryUseCases: {} }))
const readBalance = vi.hoisted(() => vi.fn<(id: string) => Promise<number>>())
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: { getWallets: async () => WALLETS, readBalance },
}))

const FIRST = userTransaction('t1', { date: '2025-01-01' })
const LATER = userTransaction('t2', { date: '2025-03-01', type: 'income' })

beforeEach(async () => {
  setActivePinia(createPinia())
  useSessionStore().unlock(user('orata'))
  uc.getTransactions.mockResolvedValue([FIRST, LATER])
  await useWalletsStore().load()
})
afterEach(() => vi.resetAllMocks())

const ids = () => useTransactionsStore().entries.map((entry) => entry.id)

describe('scopesOf', () => {
  it('covers a range by year, and a long or open one with everything', () => {
    expect(scopesOf('2024-12-31', '2025-01-01')).toEqual([2024, 2025])
    expect(scopesOf('2025-02-01')).toEqual([2025])
    expect(scopesOf('2015-01-01', '2025-01-01')).toEqual(['all'])
    expect(scopesOf()).toEqual(['all'])
  })
})

describe('transactions store', () => {
  it('reads a year once and lists the latest first, named by wallet', async () => {
    const store = useTransactionsStore()
    expect(store.activityOn('2025-01-01')).toBeNull()
    await Promise.all([store.load([2025]), store.load([2025])])
    await store.load([2025])

    expect(uc.getTransactions.mock.calls).toEqual([['2025-01-01', '2025-12-31']])
    expect(ids()).toEqual(['t2', 't1'])
    expect(store.find('t1')).toMatchObject({ wallet: 'Cash', amount: -45_000 })
    expect(store.find('t2')?.amount).toBe(45_000)
    expect(store.activityOn('2025-01-01')).toEqual({ income: false, expense: true })
    expect(store.years).toContain(2025)
  })

  it('has every year once everything is read', async () => {
    const store = useTransactionsStore()
    await store.load(['all'])
    await store.load([2024])
    expect(uc.getTransactions).toHaveBeenCalledTimes(1)
    expect(store.statusOf([2024, 2025])).toBe('ready')
  })

  it('tries again after an error', async () => {
    uc.getTransactions.mockRejectedValueOnce(new Error('offline'))
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.statusOf([2025])).toBe('error')
    await store.load([2025])
    expect(store.statusOf([2025])).toBe('ready')
  })

  it('counts one that did not open as nothing', async () => {
    uc.getTransactions.mockResolvedValue([userTransaction('t1', { amount: null, notes: null })])
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.find('t1')).toMatchObject({ amount: 0, unreadable: true })
  })

  it('drops everything, and any late answer, when the account changes', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    let answer: (found: UserTransaction[]) => void = () => {}
    uc.getTransactions.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const late = store.load([2024])

    useSessionStore().clear()
    expect(ids()).toEqual([])
    answer([FIRST])
    await late
    expect(ids()).toEqual([])
    expect(store.statusOf([2024])).toBe('loading')
  })

  it('reads a list again when something was deleted while it was on its way', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    let answer: (found: UserTransaction[]) => void = () => {}
    uc.getTransactions
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValueOnce([LATER])
    uc.remove.mockResolvedValue(1_295_000)
    const reading = store.load(['all'])
    await store.remove(FIRST)
    answer([FIRST, LATER])
    await reading

    expect(ids()).toEqual(['t2'])
    expect(useWalletsStore().find('w-cash')?.balance).toBe(1_295_000)
  })

  it('drops a read from before a failed change that went through all the same', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    readBalance.mockResolvedValue(1_295_000)
    uc.remove.mockRejectedValue(new ApiError(0, 'Failed to fetch'))
    let answer: (found: UserTransaction[]) => void = () => {}
    uc.getTransactions
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue([LATER])
    await expect(store.remove(FIRST)).rejects.toThrow('Failed to fetch')
    await expect(store.remove(FIRST)).rejects.toThrow('Failed to fetch')
    await flushPromises()

    answer([FIRST, LATER])
    await flushPromises()
    expect(ids()).toEqual(['t2'])
  })

  it('reads the list and the balance again after a failed change', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    // The deletion went through, but its answer was lost.
    uc.remove.mockRejectedValue(new ApiError(0, 'Failed to fetch'))
    uc.getTransactions.mockResolvedValue([LATER])
    readBalance.mockResolvedValue(1_295_000)

    await expect(store.remove(FIRST)).rejects.toThrow('Failed to fetch')
    await flushPromises()

    expect(ids()).toEqual(['t2'])
    expect(useWalletsStore().find('w-cash')?.balance).toBe(1_295_000)
  })

  it('reads the balance again when the answers of two changes to a wallet cross', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    let answerFirst: (balance: number) => void = () => {}
    uc.remove
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce(0)
    readBalance.mockResolvedValue(0)

    const first = store.remove(FIRST)
    await store.remove(LATER)
    expect(readBalance).not.toHaveBeenCalled()
    // From before the other deletion.
    answerFirst(-20)
    await first
    expect(useWalletsStore().find('w-cash')?.balance).toBe(0)
    await flushPromises()

    expect(readBalance).toHaveBeenCalledOnce()
    expect(useWalletsStore().find('w-cash')?.balance).toBe(0)
    expect(ids()).toEqual([])
    expect(store.outOfDate).toBe(false)
  })

  it("says that a wallet's read failed while another's is still on its way", async () => {
    const other = WALLETS.find((wallet) => wallet.id !== FIRST.walletId)!.id
    const elsewhere = userTransaction('t3', { date: '2025-02-01', walletId: other })
    uc.getTransactions.mockResolvedValue([FIRST, LATER, elsewhere])
    const store = useTransactionsStore()
    await store.load([2025])
    readBalance.mockImplementation((id) =>
      id === other ? new Promise(() => {}) : Promise.reject(new ApiError(0, 'Failed to fetch')),
    )
    uc.remove.mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
    await expect(store.remove(elsewhere)).rejects.toThrow('Failed to fetch')
    await flushPromises()
    expect(store.outOfDate).toBe(false)

    let answerSecond: (balance: number) => void = () => {}
    uc.remove
      .mockResolvedValueOnce(-20)
      .mockReturnValueOnce(new Promise((resolve) => (answerSecond = resolve)))
    const both = [store.remove(FIRST), store.remove(LATER)]
    await both[0]
    answerSecond(0)
    await both[1]
    await flushPromises()
    expect(store.outOfDate).toBe(true)

    // A retry that hangs settles nothing.
    readBalance.mockImplementation(() => new Promise(() => {}))
    void store.reconcile()
    await flushPromises()
    expect(store.outOfDate).toBe(true)

    // Reading it again settles it, whatever became of the other wallet's.
    readBalance.mockImplementation((id) =>
      id === other ? new Promise(() => {}) : Promise.resolve(0),
    )
    void store.reconcile()
    await flushPromises()
    expect(store.outOfDate).toBe(false)
    expect(useWalletsStore().find(FIRST.walletId)?.balance).toBe(0)
  })

  it("does not let the previous account's reads hide what is out of date", async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    uc.remove.mockRejectedValue(new ApiError(0, 'Failed to fetch'))
    // The first account's read stays on its way.
    readBalance.mockReturnValueOnce(new Promise(() => {}))
    await expect(store.remove(FIRST)).rejects.toThrow('Failed to fetch')
    expect(store.outOfDate).toBe(false)

    useSessionStore().clear()
    useSessionStore().unlock(user('other'))
    readBalance.mockRejectedValue(new ApiError(0, 'Failed to fetch'))
    await expect(store.remove(FIRST)).rejects.toThrow('Failed to fetch')
    await flushPromises()
    expect(store.outOfDate).toBe(true)
  })
})
