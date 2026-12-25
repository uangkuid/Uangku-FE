import { beforeEach, describe, it, expect, vi } from 'vitest'

import { createPinia, setActivePinia } from 'pinia'
import type { Category } from '@/core/model'
import { CATEGORIES, category } from '@/features/category/__tests__/fixtures'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { ledger, transfer } from '@/features/transaction/__tests__/fixtures'
import { toTransactionEntry } from '../../transactionEntry'
import {
  describeSelection,
  filterTypes,
  noFilters,
  useTransactionFiltersStore,
} from '../transactionFilters'

const getCategories = vi.hoisted(() => vi.fn<() => Promise<Category[]>>())
vi.mock('@/features/category/di', () => ({ categoryUseCases: { getCategories } }))
const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
vi.mock('@/features/wallet/di', () => ({ walletUseCases: { getWallets } }))

describe('transaction filters', () => {
  beforeEach(async () => {
    setActivePinia(createPinia())
    getCategories.mockResolvedValue(CATEGORIES)
    await useCategoriesStore().load()
  })

  const matching = () => {
    const filters = useTransactionFiltersStore()
    return ledger.filter(filters.matches).map((entry) => entry.id)
  }

  it('lets everything through while nothing is chosen', () => {
    expect(matching()).toHaveLength(ledger.length)
    expect(useTransactionFiltersStore().chips).toEqual([])
  })

  it('combines the date range, type and category', () => {
    const filters = useTransactionFiltersStore()
    filters.apply({
      ...noFilters(),
      from: '2025-01-01',
      to: '2025-01-10',
      types: ['expense'],
      categories: ['Investment'],
    })

    expect(matching()).toEqual(['t5b', 't5c'])
    expect(filters.chips.map((chip) => chip.label)).toEqual([
      '1 Jan 25 – 10 Jan 25',
      'Expense',
      'Investment',
    ])
  })

  it('keeps the only wallet in force when it is chosen, but not every one of several', async () => {
    const filters = useTransactionFiltersStore()
    getWallets.mockResolvedValueOnce(WALLETS.slice(0, 1))
    await useWalletsStore().load()
    filters.apply({ ...noFilters(), wallets: ['w-cash'] })
    expect(filters.chips.map((chip) => chip.label)).toEqual(['Cash'])

    setActivePinia(createPinia())
    getWallets.mockResolvedValueOnce(WALLETS)
    await useWalletsStore().load()
    const several = useTransactionFiltersStore()
    several.apply({ ...noFilters(), wallets: WALLETS.map((wallet) => wallet.id) })
    expect(several.chips).toEqual([])
  })

  it('searches across the category and the notes', () => {
    useTransactionFiltersStore().search = 'food warteg'
    expect(matching()).toEqual(['t1'])
  })

  it('takes a range without an end as that one day', () => {
    useTransactionFiltersStore().apply({ ...noFilters(), from: '2025-01-03' })

    expect(matching()).toEqual(['t3a', 't3b'])
  })

  it('does not restrict a group with everything selected', () => {
    const filters = useTransactionFiltersStore()
    filters.apply({ ...noFilters(), types: filterTypes.map((type) => type.value) })

    expect(matching()).toHaveLength(ledger.length)
    expect(filters.chips).toEqual([])
  })

  it('offers each category name once', () => {
    const filters = useTransactionFiltersStore()
    const names = filters.categoryOptions.map((option) => option.value)

    // Income and expense both have an "Investment".
    expect(names.filter((name) => name === 'Investment')).toHaveLength(1)
    expect(names).toHaveLength(CATEGORIES.length - 1)

    filters.apply({ ...noFilters(), categories: names })
    expect(filters.chips).toEqual([])
  })

  it('keeps a filter in sight when the list no longer has its category', () => {
    const filters = useTransactionFiltersStore()
    // As after the server renamed or removed a category that is filtered on.
    filters.apply({ ...noFilters(), categories: ['Groceries'] })

    expect(filters.categoryOptions.map((option) => option.value)).toContain('Groceries')
    expect(filters.chips.map((chip) => chip.label)).toEqual(['Groceries'])
    expect(matching()).toEqual([])
  })

  it('keeps filtering when every option is selected and one has left the list', async () => {
    setActivePinia(createPinia())
    getCategories.mockResolvedValueOnce([category('expense', 'Food')])
    await useCategoriesStore().load()
    const filters = useTransactionFiltersStore()

    // As many names as there are options: the listed one, and one the list no longer has.
    filters.apply({ ...noFilters(), categories: ['Food', 'Groceries'] })

    expect(filters.chips.map((chip) => chip.label)).toEqual(['Food, Groceries'])
    expect(matching()).toEqual(['t1', 't4'])

    // Everything listed, and nothing else, is no restriction.
    filters.apply({ ...noFilters(), categories: ['Food'] })
    expect(filters.chips).toEqual([])
  })

  it('describes only the selected options that are offered', () => {
    const options = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ]

    expect(describeSelection(['x', 'y'], options)).toBe('')
    expect(describeSelection(['a', 'x'], options)).toBe('A')
  })

  it('never matches a type for a transaction that did not open', () => {
    const filters = useTransactionFiltersStore()
    const locked = { ...ledger[0]!, type: null, unreadable: true }

    filters.apply({ ...noFilters(), types: ['expense'] })

    expect(filters.matches(locked)).toBe(false)
    expect(filters.matches(ledger[0]!)).toBe(true)
  })

  it('tells transfers from income and expenses, and finds them by either wallet', () => {
    const filters = useTransactionFiltersStore()
    const side = toTransactionEntry(transfer('x').out, { name: 'Cash' } as never, undefined, {
      name: 'Bank Permata',
    } as never)

    filters.apply({ ...noFilters(), types: ['transfer'] })
    expect(matching()).toEqual([])
    expect(filters.matches(side)).toBe(true)
    filters.apply({ ...noFilters(), types: ['income', 'expense'] })
    expect(matching()).toHaveLength(ledger.length)
    expect(filters.matches(side)).toBe(false)

    filters.clear()
    filters.search = 'permata'
    expect(filters.matches(side)).toBe(true)
  })

  it('drops one group at a time and searches the text', () => {
    const filters = useTransactionFiltersStore()
    filters.apply({ ...noFilters(), wallets: ['w-dana'], types: ['expense'] })
    filters.remove('wallets')
    filters.search = 'grab'

    expect(matching()).toEqual(['t3b'])
    expect(filters.chips.map((chip) => chip.group)).toEqual(['types'])
  })
})
