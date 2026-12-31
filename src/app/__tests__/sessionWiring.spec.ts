import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { reportAnswer, reportNoAnswer } from '@/core/network/connection'
import { useSessionStore } from '@/core/session/sessionStore'
import { RECHECK_MS, wireSession } from '../sessionWiring'

const ensureSessionRestored = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock('@/features/auth/presentation/guards/authGuard', () => ({
  ensureSessionRestored,
  loginRoute: () => ({ name: 'login' }),
}))

const useCases = vi.hoisted(() => ({
  restoreSession: vi.fn<() => Promise<null>>(async () => null),
  recordContact: vi.fn<(user: unknown) => void>(),
  dropOfflineAccess: vi.fn<() => void>(),
  rememberAccount: vi.fn<(user: unknown) => void>(),
}))
vi.mock('@/features/auth/di', () => ({ authUseCases: useCases }))

const page = { template: '<div />' }
let stop: () => void
beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})

it('asks the server again when a refresh dropped the session, then shows the login', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: page },
      { path: '/login', name: 'login', component: page, meta: { public: true } },
    ],
  })
  await router.push('/')
  const session = useSessionStore()
  const user = { id: 'a', name: 'A', email: 'a@email.com', avatar: null, isPinEnabled: false }
  session.unlock({ ...user, family: null })
  // The new account's session answers without its keys.
  ensureSessionRestored.mockImplementation(async () =>
    session.lock({ ...user, id: 'b', family: null }),
  )
  stop = wireSession(router)

  session.reset()
  await flushPromises()

  expect(ensureSessionRestored).toHaveBeenCalledTimes(1)
  expect(router.currentRoute.value.name).toBe('login')
})

it('asks for a session that was opened without the server, and follows its answer', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', name: 'home', component: page, meta: { public: true } }],
  })
  await router.push('/')
  const session = useSessionStore()
  const user = {
    id: 'a',
    name: 'A',
    email: 'a@email.com',
    avatar: null,
    isPinEnabled: false,
    family: null,
  }
  reportNoAnswer()
  stop = wireSession(router)
  session.unlock(user)
  expect(useCases.restoreSession).not.toHaveBeenCalled()

  reportAnswer()
  await flushPromises()
  expect(useCases.restoreSession).toHaveBeenCalledOnce()

  session.setAccessToken('token')
  await flushPromises()
  expect(useCases.recordContact).toHaveBeenCalledWith(user)

  // Signing out by oneself is not the server ending it.
  session.clear()
  expect(useCases.dropOfflineAccess).not.toHaveBeenCalled()
  session.clear(null, true)
  expect(useCases.dropOfflineAccess).toHaveBeenCalledOnce()
})

it('keeps asking, less and less often, while the server answers without deciding', async () => {
  vi.useFakeTimers()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', name: 'home', component: page, meta: { public: true } }],
  })
  await router.push('/')
  const session = useSessionStore()
  reportAnswer()
  stop = wireSession(router)
  useCases.restoreSession.mockRejectedValue(new Error('503'))
  // The connection was there all along: only the session tells.
  session.lock({
    id: 'a',
    name: 'A',
    email: 'a@email.com',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
  await flushPromises()
  expect(useCases.restoreSession).not.toHaveBeenCalled()

  await vi.advanceTimersByTimeAsync(RECHECK_MS)
  expect(useCases.restoreSession).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(RECHECK_MS)
  expect(useCases.restoreSession).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(RECHECK_MS)
  expect(useCases.restoreSession).toHaveBeenCalledTimes(2)

  // The following waits are 60, 120 and 240 seconds, then capped at five minutes.
  await vi.advanceTimersByTimeAsync(420_000)
  expect(useCases.restoreSession).toHaveBeenCalledTimes(5)
  await vi.advanceTimersByTimeAsync(299_999)
  expect(useCases.restoreSession).toHaveBeenCalledTimes(5)
  await vi.advanceTimersByTimeAsync(1)
  expect(useCases.restoreSession).toHaveBeenCalledTimes(6)

  session.setAccessToken('token')
  await vi.advanceTimersByTimeAsync(100 * RECHECK_MS)
  expect(useCases.restoreSession).toHaveBeenCalledTimes(6)
  useCases.restoreSession.mockReset().mockResolvedValue(null)
})

it('remembers the account of every session, also one that ends at once', () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', name: 'home', component: page, meta: { public: true } }],
  })
  const session = useSessionStore()
  const user = {
    id: 'a',
    name: 'A',
    email: 'a@email.com',
    avatar: null,
    isPinEnabled: false,
    family: null,
  }
  stop = wireSession(router)

  session.lock(user)
  session.clear()

  expect(useCases.rememberAccount).toHaveBeenCalledExactlyOnceWith(user)
})
