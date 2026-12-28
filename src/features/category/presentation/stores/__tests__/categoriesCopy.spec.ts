import { beforeEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FakeOfflineCache } from '@/core/cache/__tests__/fakeOfflineCache'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import type { Category, SubCategory } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES, subCategory, user } from '../../../__tests__/fixtures'
import { MAX_AGE_MS, useCategoriesStore } from '../categories'

vi.mock('@/core/cache/OfflineCache', async () => {
  const { fakeOfflineCache } = await import('@/core/cache/__tests__/fakeOfflineCache')
  return { offlineCache: fakeOfflineCache() }
})
const cache = offlineCache as unknown as FakeOfflineCache
const uc = vi.hoisted(() => ({
  getCategories: vi.fn<() => Promise<Category[]>>(),
  getSubCategories: vi.fn<(id: string) => Promise<SubCategory[]>>(),
  createSubCategory: vi.fn<() => Promise<SubCategory>>(),
}))
vi.mock('@/features/category/di', () => ({ categoryUseCases: uc }))

function reload() {
  setActivePinia(createPinia())
  useSessionStore().unlock(user('u1'))
}
beforeEach(() => {
  cache.copies.clear()
  uc.getCategories.mockReset().mockResolvedValue(CATEGORIES)
  uc.getSubCategories.mockReset().mockImplementation(async (id) => [subCategory(id, 'Coffee')])
  reload()
})

it('shows the categories and subcategories of this device until the server answers', async () => {
  const before = useCategoriesStore()
  await Promise.all([before.load(), before.loadSubCategories('food')])
  reload()
  uc.getCategories.mockRejectedValueOnce(new Error('offline'))
  uc.getSubCategories.mockRejectedValueOnce(new Error('offline'))
  const store = useCategoriesStore()
  await Promise.all([store.load(), store.loadSubCategories('food')])

  expect([store.status, store.list]).toEqual(['ready', CATEGORIES])
  expect(useSavedCopiesStore().failed).toBe(true)
  expect(store.subCategoriesOf('food').items.map(({ name }) => name)).toEqual(['Coffee'])

  uc.getCategories.mockResolvedValue(CATEGORIES.slice(0, 1))
  useSavedCopiesStore().refresh()
  await flushPromises()
  expect(store.list).toHaveLength(1)
  expect(uc.getSubCategories).toHaveBeenCalledTimes(3)
  expect(useSavedCopiesStore().since).toBeNull()
})

it('asks again for a list that could not be renewed', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const store = useCategoriesStore()
  await store.load()
  vi.setSystemTime(Date.now() + MAX_AGE_MS)
  uc.getCategories.mockRejectedValueOnce(new Error('offline'))
  await store.load()
  useSavedCopiesStore().refresh()
  await flushPromises()
  useSavedCopiesStore().refresh()
  await flushPromises()
  vi.useRealTimers()
  // Once read, once in vain, once again; then it is fresh.
  expect(uc.getCategories).toHaveBeenCalledTimes(3)
})

it('leaves the copy as old as it was after a save that failed', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const store = useCategoriesStore()
  await store.loadSubCategories('food')
  const { savedAt } = cache.copies.get('subcategories:food')!

  vi.setSystemTime(Date.now() + 1000)
  uc.createSubCategory.mockRejectedValueOnce(new Error('offline'))
  uc.getSubCategories.mockRejectedValueOnce(new Error('offline'))
  await expect(store.createSubCategory('food', 'Beans')).rejects.toThrow('offline')
  await flushPromises()
  vi.useRealTimers()

  expect(cache.copies.get('subcategories:food')!.savedAt).toBe(savedAt)
})

it('does not keep an answer for whoever signed in since', async () => {
  let answer: (items: SubCategory[]) => void = () => {}
  uc.getSubCategories.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const loading = useCategoriesStore().loadSubCategories('food')
  useSessionStore().unlock(user('u2'))
  answer([subCategory('food', 'Coffee')])
  await loading
  expect(cache.copies.size).toBe(0)
})
