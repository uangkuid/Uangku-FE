import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSessionStore } from '@/core/session/sessionStore'
import type { OfflineAccess } from '@/features/auth/domain/OfflineAccessRepository'
import { user } from '@/features/category/__tests__/fixtures'
import { wireOfflineCache } from '../offlineCacheWiring'

const offlineAccess = vi.hoisted(() => vi.fn<() => OfflineAccess>())
vi.mock('@/features/auth/di', () => ({ authUseCases: { offlineAccess } }))

const keepOnly = vi.spyOn(offlineCache, 'keepOnly').mockResolvedValue()
let stop = () => {}
beforeEach(() => {
  setActivePinia(createPinia())
  keepOnly.mockClear()
  offlineAccess.mockReturnValue({ state: 'ready', user: user('u1') })
})
afterEach(() => stop())

it('keeps the copies of whoever this device can unlock for, and deletes them after that', async () => {
  const session = useSessionStore()
  session.lock(user('u1'))
  stop = wireOfflineCache()
  expect(offlineCache.trustedUser()).toBe('u1')
  expect(keepOnly).toHaveBeenLastCalledWith('u1')

  offlineAccess.mockReturnValue({ state: 'none' })
  session.clear()
  await nextTick()
  expect(offlineCache.trustedUser()).toBeNull()
  expect(keepOnly).toHaveBeenLastCalledWith(null)
})

it('deletes them when another tab, or the flag, took the trust away', async () => {
  useSessionStore().lock(user('u1'))
  stop = wireOfflineCache()
  offlineAccess.mockReturnValue({ state: 'none' })
  window.dispatchEvent(new Event('storage'))
  expect(keepOnly).toHaveBeenLastCalledWith(null)

  stop()
  keepOnly.mockClear()
  document.dispatchEvent(new Event('visibilitychange'))
  expect(keepOnly).not.toHaveBeenCalled()
})

it('deletes them when another account signs in', async () => {
  stop = wireOfflineCache()
  useSessionStore().unlock(user('u2'))
  await nextTick()
  expect(keepOnly).toHaveBeenLastCalledWith(null)
})

it('looks at the trust that a sign-in leaves, not at what was there before it', async () => {
  offlineAccess.mockReturnValue({ state: 'none' })
  stop = wireOfflineCache()
  useSessionStore().unlock(user('u1'))
  offlineAccess.mockReturnValue({ state: 'ready', user: user('u1') })
  await nextTick()
  expect(keepOnly).toHaveBeenLastCalledWith('u1')
})
