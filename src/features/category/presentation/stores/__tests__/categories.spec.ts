import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Category, SubCategory } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES, subCategory, user } from '../../../__tests__/fixtures'
import { MAX_AGE_MS, useCategoriesStore } from '../categories'

const useCases = vi.hoisted(() => ({
  getCategories: vi.fn<() => Promise<Category[]>>(),
  getSubCategories: vi.fn<(categoryId: string) => Promise<SubCategory[]>>(),
}))
vi.mock('@/features/category/di', () => ({ categoryUseCases: useCases }))

beforeEach(() => {
  setActivePinia(createPinia())
  useCases.getCategories.mockResolvedValue(CATEGORIES)
  useCases.getSubCategories.mockImplementation(async (id) => [subCategory(id, 'Coffee')])
})

afterEach(() => {
  vi.resetAllMocks()
  vi.useRealTimers()
})

describe('categories store', () => {
  it('shares one request and keeps the list while it is fresh', async () => {
    const store = useCategoriesStore()
    expect(store.status).toBe('idle')

    const first = store.load()
    const second = store.load()
    expect(store.status).toBe('loading')
    await Promise.all([first, second])
    await store.load()

    expect(useCases.getCategories).toHaveBeenCalledTimes(1)
    expect(store.status).toBe('ready')
    expect(store.ofType('income').map((item) => item.name)).toEqual([
      'Salary',
      'Investment',
      'Bonus',
      'Other Income',
    ])
  })

  it('turns to error, and tries again on the next load', async () => {
    useCases.getCategories.mockRejectedValueOnce(new Error('offline'))
    const store = useCategoriesStore()

    await store.load()
    expect(store.status).toBe('error')

    await store.load()
    expect(store.status).toBe('ready')
    expect(store.list).toEqual(CATEGORIES)
  })

  it('reads an old list again, and keeps showing it when that fails', async () => {
    vi.useFakeTimers()
    const store = useCategoriesStore()
    await store.load()

    vi.advanceTimersByTime(MAX_AGE_MS)
    useCases.getCategories.mockRejectedValueOnce(new Error('offline'))
    const refresh = store.load()
    expect(store.status).toBe('ready')
    await refresh

    expect(store.status).toBe('ready')
    expect(store.list).toEqual(CATEGORIES)

    // The failed read does not count: the next one asks again.
    await store.load()
    expect(useCases.getCategories).toHaveBeenCalledTimes(3)
  })

  it("reads each category's subcategories once", async () => {
    const store = useCategoriesStore()
    expect(store.subCategoriesOf('food').status).toBe('idle')

    await Promise.all([store.loadSubCategories('food'), store.loadSubCategories('food')])
    await store.loadSubCategories('food')
    await store.loadSubCategories('bills')

    expect(useCases.getSubCategories.mock.calls).toEqual([['food'], ['bills']])
    expect(store.subCategoriesOf('food').items).toEqual([subCategory('food', 'Coffee')])
  })

  it("drops a user's subcategories when the session changes hands", async () => {
    const session = useSessionStore()
    session.unlock(user('orata'))
    const store = useCategoriesStore()
    await store.load()
    await store.loadSubCategories('food')

    let answer: (items: SubCategory[]) => void = () => {}
    useCases.getSubCategories.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    )
    const late = store.loadSubCategories('bills')
    session.clear()
    // The answer for the old user arrives after the sign-out.
    answer([subCategory('bills', 'Water')])
    await late

    expect(store.subCategoriesOf('food').status).toBe('idle')
    expect(store.subCategoriesOf('bills').items).toEqual([])
    // The categories are public.
    expect(store.list).toEqual(CATEGORIES)
  })
})
