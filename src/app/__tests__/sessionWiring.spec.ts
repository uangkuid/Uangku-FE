import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'
import { wireSession } from '../sessionWiring'

const ensureSessionRestored = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock('@/features/auth/presentation/guards/authGuard', () => ({
  ensureSessionRestored,
  loginRoute: () => ({ name: 'login' }),
}))

const page = { template: '<div />' }
let stop: () => void
beforeEach(() => setActivePinia(createPinia()))
afterEach(() => stop())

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
