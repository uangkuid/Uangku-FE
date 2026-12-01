import { beforeEach, describe, it, expect, vi } from 'vitest'

import { createPinia, setActivePinia } from 'pinia'
import { CATEGORIES } from '@/features/category/__tests__/fixtures'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { ledger } from '@/features/transaction/data/prototype/transactions'
import { filterTypes, noFilters, useTransactionFiltersStore } from '../transactionFilters'

vi.mock('@/features/category/di', async () => {
  const { CATEGORIES } = await import('@/features/category/__tests__/fixtures')
  return { categoryUseCases: { getCategories: async () => CATEGORIES } }
})

describe('transaction filters', () => {
  beforeEach(async () => {
    setActivePinia(createPinia())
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

  it('drops one group at a time and searches the text', () => {
    const filters = useTransactionFiltersStore()
    filters.apply({ ...noFilters(), wallets: ['Dana'], types: ['expense'] })
    filters.remove('wallets')
    filters.search = 'grab'

    expect(matching()).toEqual(['t3b'])
    expect(filters.chips.map((chip) => chip.group)).toEqual(['types'])
  })
})
