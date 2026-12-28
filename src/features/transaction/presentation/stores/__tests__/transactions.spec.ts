import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { ApiError } from '@/core/network/ApiError'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { useSessionStore } from '@/core/session/sessionStore'
import { user } from '@/features/category/__tests__/fixtures'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type {
  TransactionDraft,
  TransferDraft,
  UserTransaction,
} from '@/features/transaction/domain/model/UserTransaction'
import type {
  SavedTransaction,
  SavedTransfer,
} from '@/features/transaction/domain/TransactionRepository'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import {
  KEY_STATE,
  MEMBERS,
  fakeFamilyUseCases,
} from '@/features/family/presentation/__tests__/fakeFamily'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { scopesOf, useTransactionsStore } from '../transactions'

const uc = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  getFamilyTransactions:
    vi.fn<(familyId: string, from: string, to: string) => Promise<UserTransaction[]>>(),
  record: vi.fn<(draft: TransactionDraft) => Promise<SavedTransaction>>(),
  remove: vi.fn<() => Promise<number>>(),
  recordTransfer: vi.fn<(draft: TransferDraft) => Promise<SavedTransfer>>(),
  updateTransfer: vi.fn<() => Promise<SavedTransfer>>(),
  removeTransfer: vi.fn<() => Promise<{ out: number; in: number }>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))
const renameSubCategory = vi.hoisted(() => vi.fn<() => Promise<object>>())
const getSubCategories = vi.hoisted(() => vi.fn<() => Promise<object[]>>())
vi.mock('@/features/category/di', () => ({
  categoryUseCases: { renameSubCategory, getSubCategories },
}))
const readBalance = vi.hoisted(() => vi.fn<(id: string) => Promise<number>>())
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: {
    getWallets: async () => WALLETS,
    getFamilyWallets: async () => WALLETS.filter((wallet) => wallet.family),
    readBalance,
  },
}))
const familyDi = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => familyDi)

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

    expect(uc.getTransactions.mock.calls).toEqual([
      ['2025-01-01', '2025-12-31', expect.any(Function)],
    ])
    expect(ids()).toEqual(['t2', 't1'])
    expect(store.find('t1')).toMatchObject({ wallet: 'Cash', amount: -45_000 })
    expect(store.find('t2')?.amount).toBe(45_000)
    expect(store.activityOn('2025-01-01')).toEqual({
      income: false,
      expense: true,
      transfer: false,
    })
    expect(store.years).toContain(2025)
  })

  it('tells how far opening has come, until there is an answer', async () => {
    let answer: (found: UserTransaction[]) => void = () => {}
    let onOpened: (opened: number, total: number) => void = () => {}
    uc.getTransactions.mockImplementationOnce((...args: unknown[]) => {
      onOpened = args[2] as typeof onOpened
      return new Promise((resolve) => (answer = resolve))
    })
    const store = useTransactionsStore()
    const loading = store.load(['all'])
    await vi.waitFor(() => expect(uc.getTransactions).toHaveBeenCalled())
    expect(store.progressOf(['all'])).toBeNull()

    onOpened(0, 1000)
    // Between two of a hundred steps.
    onOpened(15, 1000)
    expect(store.progressOf(['all'], ['personal'])).toEqual({ opened: 0, total: 1000 })
    onOpened(20, 1000)
    expect(store.progressOf(['all'])).toEqual({ opened: 20, total: 1000 })

    answer([FIRST])
    await loading
    expect(store.progressOf(['all'])).toBeNull()
  })

  it('has every year once everything is read', async () => {
    const store = useTransactionsStore()
    await store.load(['all'])
    await store.load([2024])
    expect(uc.getTransactions).toHaveBeenCalledTimes(1)
    expect(store.statusOf([2024, 2025])).toBe('ready')
  })

  it('lists a renamed subcategory by its new name', async () => {
    const coffee = { id: 's1', name: 'Coffee' }
    uc.getTransactions.mockResolvedValue([userTransaction('t1', { subCategory: coffee })])
    const store = useTransactionsStore()
    await store.load([2025])

    renameSubCategory.mockResolvedValue({ id: 's1', name: 'Beans' })
    await useCategoriesStore().renameSubCategory(
      { ...coffee, categoryId: 'expense-food', familyId: null },
      'Beans',
    )

    expect(store.find('t1')?.subCategoryName).toBe('Beans')
  })

  it('names a subcategory by its new name in what is answered after the rename', async () => {
    const coffee = { id: 's1', name: 'Coffee' }
    const known = { ...coffee, categoryId: 'expense-food', familyId: null }
    getSubCategories.mockResolvedValue([{ ...known, name: 'Beans' }])
    await useCategoriesStore().loadSubCategories('expense-food')
    const store = useTransactionsStore()
    await store.load([2025])
    // Sent with the old name, before the rename.
    uc.record.mockResolvedValue({
      transaction: userTransaction('t3', { categoryId: 'expense-food', subCategory: coffee }),
      balance: 0,
    })

    await store.record({ walletId: 'w-cash' } as TransactionDraft)

    expect(store.find('t3')?.subCategoryName).toBe('Beans')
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

describe('transactions store with a family', () => {
  const shared = (id: string, fields: Partial<UserTransaction> = {}) =>
    userTransaction(id, { walletId: 'w-family', family: true, date: '2025-02-01', ...fields })
  const pending = () => new FamilyKeyError({ reason: 'pending' })

  beforeEach(() => {
    Object.assign(familyDi, fakeFamilyUseCases())
    useSessionStore().setFamily('orata', { id: 'f1', role: 'Member' })
    uc.getFamilyTransactions.mockResolvedValue([shared('s1', { recordedBy: 'u2' })])
  })

  it('lists the family’s with the personal ones, each read once', async () => {
    const store = useTransactionsStore()
    await useWalletsStore().load()
    await store.load([2025])
    await store.load([2025])

    expect(uc.getFamilyTransactions.mock.calls).toEqual([
      ['f1', '2025-01-01', '2025-12-31', expect.any(Function)],
    ])
    expect(ids()).toEqual(['t2', 's1', 't1'])
    expect(store.find('s1')).toMatchObject({ family: true, wallet: 'Family Cash' })
  })

  it('orders a day by when each was recorded', async () => {
    const day = { date: '2025-02-01' }
    uc.getTransactions.mockResolvedValue([
      userTransaction('late', { ...day, recordedAt: '2025-02-01T12:00:00+07:00' }),
      userTransaction('early', { ...day, recordedAt: '2025-02-01T08:00:00+07:00' }),
    ])
    uc.getFamilyTransactions.mockResolvedValue([
      shared('between', { recordedAt: '2025-02-01T03:00:00.000Z' }),
    ])
    await useTransactionsStore().load([2025])
    expect(ids()).toEqual(['late', 'between', 'early'])
  })

  it('shows the personal ones while the family is locked, and the rest once it opens', async () => {
    familyDi.familyKeyUseCases.openFamilyKey.mockRejectedValue(pending())
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.statusOf([2025])).toBe('ready')
    expect(uc.getFamilyTransactions).not.toHaveBeenCalled()
    expect(ids()).toEqual(['t2', 't1'])

    await useFamilyStore().unlockWithSecret('UANGKU-SECRET')
    await flushPromises()
    expect(ids()).toEqual(['t2', 's1', 't1'])
  })

  it('tells a family read that failed from the personal one, and tries only that again', async () => {
    uc.getFamilyTransactions.mockRejectedValueOnce(new Error('offline'))
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.statusOf([2025])).toBe('error')
    expect(store.statusOf([2025], ['personal'])).toBe('ready')

    await store.load([2025])
    expect(store.statusOf([2025])).toBe('ready')
    expect(uc.getTransactions).toHaveBeenCalledOnce()
  })

  it('tries again when the family did not open, and by itself once it does', async () => {
    familyDi.familyKeyUseCases.openFamilyKey
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.statusOf([2025])).toBe('error')
    expect(ids()).toEqual(['t2', 't1'])

    await store.load([2025])
    expect(store.statusOf([2025])).toBe('error')

    await useFamilyStore().reload()
    await flushPromises()
    expect(store.statusOf([2025])).toBe('ready')
    expect(ids()).toEqual(['t2', 's1', 't1'])
    expect(uc.getTransactions).toHaveBeenCalledOnce()
  })

  it('says so when a change went through but the list could not be read after it', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    uc.remove.mockResolvedValue(1_900_000)
    uc.getFamilyTransactions.mockRejectedValueOnce(new Error('offline'))
    await store.remove(store.get('s1')!)
    await flushPromises()
    expect(store.outOfDate).toBe(true)

    uc.getFamilyTransactions.mockResolvedValue([shared('theirs')])
    await store.reconcile()
    expect(store.outOfDate).toBe(false)
    expect(ids()).toEqual(['t2', 'theirs', 't1'])
  })

  it('forgets the family’s when the family is left, also those still on their way', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    let answer: (found: UserTransaction[]) => void = () => {}
    uc.getFamilyTransactions.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const refreshing = store.refreshFamily()

    useSessionStore().setFamily('orata', null)
    expect(ids()).toEqual(['t2', 't1'])
    answer([shared('s1')])
    await refreshing
    expect(ids()).toEqual(['t2', 't1'])
    expect(store.statusOf([2025])).toBe('ready')
  })

  it('reads the family’s again after a change there: others may have written too', async () => {
    const store = useTransactionsStore()
    await useWalletsStore().load()
    await store.load([2025])
    const saved = shared('s2', { recordedAt: '2025-02-01T09:00:00+07:00' })
    uc.record.mockResolvedValue({ transaction: saved, balance: 1_900_000 })
    uc.getFamilyTransactions.mockResolvedValue([saved, shared('s1'), shared('theirs')])

    await store.record({ walletId: 'w-family' } as TransactionDraft)
    expect(useWalletsStore().find('w-family')?.balance).toBe(1_900_000)
    await flushPromises()
    expect(ids()).toEqual(['t2', 's2', 's1', 'theirs', 't1'])
    expect(uc.getTransactions).toHaveBeenCalledOnce()
  })

  it('keeps the newer of two answers that cross', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    let answer: (found: UserTransaction[]) => void = () => {}
    uc.getFamilyTransactions
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValueOnce([shared('new')])
    const older = store.refreshFamily()
    await store.refreshFamily()
    answer([shared('old')])
    await older
    expect(ids()).toEqual(['t2', 'new', 't1'])
  })

  it('reads everything instead of also each year, once everything is here', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    await store.load(['all'])
    uc.getFamilyTransactions.mockClear()
    await store.refreshFamily()
    expect(uc.getFamilyTransactions.mock.calls).toEqual([
      ['f1', '1970-01-01', '9999-12-31', expect.any(Function)],
    ])
  })

  it.each([
    ['a year', [2025], ['all']],
    ['everything', ['all'], [2025]],
  ] as const)('does not let an older answer for %s undo a newer one', async (_, first, second) => {
    const store = useTransactionsStore()
    let answer: (found: UserTransaction[]) => void = () => {}
    uc.getFamilyTransactions
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue([])
    const older = store.load([...first])
    await flushPromises()
    await store.load([...second])
    answer([shared('deleted')])
    await older
    expect(ids()).toEqual(['t2', 't1'])
    expect(store.statusOf([2025, 'all'])).toBe('ready')
  })

  it('only doubts the family’s after a failed change there', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    uc.remove.mockRejectedValue(new Error('offline'))
    readBalance.mockResolvedValue(2_000_000)
    await store.remove(store.get('s1')!).catch(() => {})
    await flushPromises()
    expect(uc.getFamilyTransactions).toHaveBeenCalledTimes(2)
    expect(uc.getTransactions).toHaveBeenCalledOnce()
  })

  it('reads again once a member is verified, or the key was rotated', async () => {
    uc.getFamilyTransactions.mockResolvedValueOnce([
      shared('s1', { amount: null, notes: null, unverified: true }),
    ])
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.find('s1')).toMatchObject({ unverified: true, unreadable: true })

    familyDi.familyMemberUseCases.getMembers.mockResolvedValueOnce([...MEMBERS])
    await useFamilyStore().refreshMembers()
    await flushPromises()
    expect(store.find('s1')?.unverified).toBe(false)

    familyDi.familyKeyUseCases.openFamilyKey.mockResolvedValue({ ...KEY_STATE, keyVersion: 2 })
    await useFamilyStore().refresh()
    await flushPromises()
    expect(uc.getFamilyTransactions).toHaveBeenCalledTimes(3)
  })
})

describe('transfers in the store', () => {
  const PERSONAL = transfer('x')
  /** From the user's own Cash to the family's. */
  const MIXED = transfer('m', {}, { walletId: 'w-family', family: true })
  const draftOf = ({ out, in: into }: typeof PERSONAL) =>
    ({ out: { walletId: out.walletId }, in: { walletId: into.walletId } }) as TransferDraft
  const savedOf = ({ out, in: into }: typeof PERSONAL, left: number, reached: number) => ({
    out: { transaction: out, balance: left },
    in: { transaction: into, balance: reached },
  })
  const balance = (id: string) => useWalletsStore().find(id)?.balance

  async function withFamily() {
    Object.assign(familyDi, fakeFamilyUseCases())
    useSessionStore().setFamily('orata', { id: 'f1', role: 'Member' })
    uc.getTransactions.mockResolvedValue([MIXED.out])
    uc.getFamilyTransactions.mockResolvedValue([MIXED.in])
    await useWalletsStore().load()
    const store = useTransactionsStore()
    await store.load([2025])
    return store
  }

  it('lists both sides, and sets both balances, of a new one', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    uc.recordTransfer.mockResolvedValue(savedOf(PERSONAL, 11, 22))

    expect(await store.recordTransfer(draftOf(PERSONAL))).toEqual(PERSONAL)

    expect(ids()).toEqual(expect.arrayContaining(['x-out', 'x-in', 't1', 't2']))
    expect([balance('w-cash'), balance('w-permata')]).toEqual([11, 22])
    expect(readBalance).not.toHaveBeenCalled()
    expect(store.find('x-out')).toMatchObject({ amount: -100_000, unreadable: false })
    expect(store.find('x-in')?.amount).toBe(100_000)
    const route = { from: { wallet: 'Cash' }, to: { wallet: 'Bank Permata' } }
    expect(store.find('x-out')?.transfer).toMatchObject(route)
    expect(store.find('x-in')?.transfer).toMatchObject(route)
    // It is neither income nor an expense.
    uc.getTransactions.mockResolvedValue([PERSONAL.out, PERSONAL.in])
    await store.load([2024, 'all'])
    expect(store.activityOn('2025-01-01')).toEqual({
      income: false,
      expense: false,
      transfer: true,
    })
  })

  it('changes and deletes both sides, found from either', async () => {
    uc.getTransactions.mockResolvedValue([PERSONAL.out, PERSONAL.in])
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.getTransfer('x-out')).toEqual(PERSONAL)
    expect(store.getTransfer('x-in')).toEqual(PERSONAL)

    const changed = transfer('x', { amount: 5, revision: 2 })
    uc.updateTransfer.mockResolvedValue(savedOf(changed, 1, 2))
    await store.updateTransfer(PERSONAL, { amount: 5, notes: '', date: '2025-01-01' })
    expect(store.getTransfer('x-in')).toEqual(changed)
    expect([balance('w-cash'), balance('w-permata')]).toEqual([1, 2])

    uc.removeTransfer.mockResolvedValue({ out: 3, in: 4 })
    await store.removeTransfer(changed)
    expect(ids()).toEqual([])
    expect([balance('w-cash'), balance('w-permata')]).toEqual([3, 4])
  })

  it.each([
    [
      'is out of reach',
      [{ ...PERSONAL.out, transfer: { ...PERSONAL.out.transfer!, counterpart: null } }],
    ],
    ['is not on the list', [PERSONAL.out]],
    ['did not open', [PERSONAL.out, { ...PERSONAL.in, amount: null, notes: null }]],
  ])('offers no transfer to change when the other side %s', async (_, found) => {
    uc.getTransactions.mockResolvedValue(found)
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.getTransfer('x-out')).toBeNull()
  })

  it('has no transfer for an ordinary transaction', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    expect(store.getTransfer('t1')).toBeNull()
  })

  it('reads both wallets and the list again after a failure', async () => {
    uc.getTransactions.mockResolvedValue([PERSONAL.out, PERSONAL.in])
    const store = useTransactionsStore()
    await store.load([2025])
    // The deletion went through, but its answer was lost.
    uc.removeTransfer.mockRejectedValue(new ApiError(0, 'Failed to fetch'))
    uc.getTransactions.mockResolvedValue([])
    readBalance.mockImplementation(async (id) => (id === 'w-cash' ? 7 : 8))

    await expect(store.removeTransfer(PERSONAL)).rejects.toThrow('Failed to fetch')
    await flushPromises()

    expect(ids()).toEqual([])
    expect([balance('w-cash'), balance('w-permata')]).toEqual([7, 8])
    expect(store.outOfDate).toBe(false)
  })

  it('says so when one of the two balances cannot be read after a failure', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    uc.recordTransfer.mockRejectedValue(new ApiError(0, 'Failed to fetch'))
    readBalance.mockImplementation((id) =>
      id === 'w-cash' ? Promise.resolve(7) : Promise.reject(new Error('offline')),
    )
    await expect(store.recordTransfer(draftOf(PERSONAL))).rejects.toThrow('Failed to fetch')
    await flushPromises()
    expect(store.outOfDate).toBe(true)
  })

  it('reads again only the wallet that another change overtook', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    let answer: (saved: SavedTransfer) => void = () => {}
    uc.recordTransfer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    uc.remove.mockResolvedValue(50)
    readBalance.mockResolvedValue(40)

    const sending = store.recordTransfer(draftOf(PERSONAL))
    await store.remove(FIRST)
    // From before the deletion in the Cash wallet.
    answer(savedOf(PERSONAL, 99, 22))
    await sending
    await flushPromises()

    expect(readBalance.mock.calls).toEqual([['w-cash']])
    expect([balance('w-cash'), balance('w-permata')]).toEqual([40, 22])
  })

  it('reads only the family’s list again after one between a personal and a family wallet', async () => {
    const store = await withFamily()
    expect(store.getTransfer('m-in')).toEqual(MIXED)
    uc.getTransactions.mockClear()
    uc.getFamilyTransactions.mockClear()
    uc.updateTransfer.mockResolvedValue(savedOf(MIXED, 1, 2))
    await store.updateTransfer(MIXED, { amount: 5, notes: '', date: '2025-01-01' })
    await flushPromises()
    expect(uc.getFamilyTransactions).toHaveBeenCalledOnce()
    expect(uc.getTransactions).not.toHaveBeenCalled()
    expect([balance('w-cash'), balance('w-family')]).toEqual([1, 2])
  })

  it('still applies the personal side when the family was left meanwhile', async () => {
    const store = await withFamily()
    let answer: (balances: { out: number; in: number }) => void = () => {}
    uc.removeTransfer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const sending = store.removeTransfer(MIXED)
    useSessionStore().setFamily('orata', null)
    answer({ out: 1, in: 2 })
    await sending
    expect(ids()).toEqual([])
    expect(balance('w-cash')).toBe(1)
    expect(store.outOfDate).toBe(false)
  })

  it('applies nothing once the account changed', async () => {
    const store = useTransactionsStore()
    await store.load([2025])
    let answer: (saved: SavedTransfer) => void = () => {}
    uc.recordTransfer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const sending = store.recordTransfer(draftOf(PERSONAL))
    useSessionStore().clear()
    answer(savedOf(PERSONAL, 1, 2))
    await sending
    expect(ids()).toEqual([])
    expect(readBalance).not.toHaveBeenCalled()
  })
})
