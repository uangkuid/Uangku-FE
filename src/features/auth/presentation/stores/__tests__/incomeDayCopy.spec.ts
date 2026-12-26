import { beforeEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FakeOfflineCache } from '@/core/cache/__tests__/fakeOfflineCache'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { useSessionStore } from '@/core/session/sessionStore'
import type { IncomeDay } from '@/features/auth/domain/model/IncomeDay'
import { user } from '@/features/category/__tests__/fixtures'
import { useIncomeDayStore } from '../incomeDay'

vi.mock('@/core/cache/OfflineCache', async () => {
  const { fakeOfflineCache } = await import('@/core/cache/__tests__/fakeOfflineCache')
  return { offlineCache: fakeOfflineCache() }
})
const cache = offlineCache as unknown as FakeOfflineCache
const readIncomeDay = vi.hoisted(() => vi.fn<() => Promise<IncomeDay>>())
vi.mock('@/features/auth/di', () => ({ authUseCases: { readIncomeDay } }))

beforeEach(() => {
  cache.copies.clear()
  setActivePinia(createPinia())
  readIncomeDay.mockReset().mockResolvedValue({ state: 'set', day: 25 })
  useSessionStore().unlock(user('u1'))
})

it('goes by the day on this device until the server answers', async () => {
  await useIncomeDayStore().load()
  setActivePinia(createPinia())
  useSessionStore().unlock(user('u1'))
  readIncomeDay.mockRejectedValueOnce(new Error('offline'))
  const store = useIncomeDayStore()
  await store.load()
  expect([store.ready, store.startDay]).toEqual([true, 25])
  expect(useSavedCopiesStore().failed).toBe(true)

  readIncomeDay.mockResolvedValue({ state: 'set', day: 10 })
  useSavedCopiesStore().refresh()
  await flushPromises()
  expect(store.startDay).toBe(10)
  expect(useSavedCopiesStore().since).toBeNull()
  expect(cache.copies.get('income-day')?.value).toBe(10)
})
