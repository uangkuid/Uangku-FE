import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import type { OfflineAccess } from '../../../domain/OfflineAccessRepository'
import { AuthFailure, type AuthError } from '../../../domain/model/AuthError'
import { OFFLINE_EXPIRED_NOTICE, UNREACHABLE_NOTICE } from '../../authErrorCopy'
import { ensureSessionRestored, RESTORE_PATIENCE_MS } from '../authGuard'

const useCases = vi.hoisted(() => ({
  restoreSession: vi.fn<() => Promise<unknown>>(),
  offlineAccess: vi.fn<() => OfflineAccess>(),
}))
vi.mock('../../../di', () => ({ authUseCases: useCases }))

const USER: User = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
}
const fail = (kind: 'unreachable' | 'unexpected') => () =>
  Promise.reject(new AuthFailure({ kind } as AuthError))

beforeEach(() => {
  useCases.restoreSession.mockReset()
  setActivePinia(createPinia())
  useCases.offlineAccess.mockReturnValue({ state: 'ready', user: USER })
})
afterEach(() => vi.useRealTimers())

describe('ensureSessionRestored', () => {
  it('locks the session of a device that may unlock without the server', async () => {
    useCases.restoreSession.mockImplementation(fail('unreachable'))

    await ensureSessionRestored()

    expect(useSessionStore()).toMatchObject({ status: 'locked', user: USER, offline: true })
  })

  it('stops waiting for a slow server, without giving up its answer', async () => {
    vi.useFakeTimers()
    let answer = () => {}
    useCases.restoreSession.mockReturnValue(
      new Promise<void>((resolve) => {
        answer = resolve
      }),
    )

    const restored = ensureSessionRestored()
    await vi.advanceTimersByTimeAsync(RESTORE_PATIENCE_MS - 1)
    expect(useSessionStore().status).toBe('unknown')
    await vi.advanceTimersByTimeAsync(1)
    await restored

    expect(useSessionStore().status).toBe('locked')
    answer()
  })

  it('does not bring back a user who signed out in another tab meanwhile', async () => {
    vi.useFakeTimers()
    useCases.restoreSession.mockReturnValue(new Promise(() => {}))

    const restored = ensureSessionRestored()
    useSessionStore().clear()
    await vi.advanceTimersByTimeAsync(RESTORE_PATIENCE_MS)
    await restored

    expect(useSessionStore()).toMatchObject({ status: 'signedOut', user: null })
  })

  it('shares a pending restore across navigations and offers local unlock on a rate limit', async () => {
    let refuse: (error: AuthFailure) => void = () => {}
    useCases.restoreSession.mockReturnValue(
      new Promise<void>((_resolve, reject) => {
        refuse = reject
      }),
    )

    const first = ensureSessionRestored()
    const second = ensureSessionRestored()
    expect(useCases.restoreSession).toHaveBeenCalledOnce()
    refuse(new AuthFailure({ kind: 'rateLimited', retryAfter: 60 }))

    await Promise.all([first, second])
    expect(useSessionStore()).toMatchObject({ status: 'locked', user: USER, offline: true })
  })

  it('keeps waiting when the access is gone by then', async () => {
    vi.useFakeTimers()
    let answer = () => {}
    useCases.restoreSession.mockReturnValue(
      new Promise<void>((resolve) => {
        answer = () => {
          useSessionStore().lock({ ...USER, id: 'u2' })
          resolve()
        }
      }),
    )

    const restored = ensureSessionRestored()
    useCases.offlineAccess.mockReturnValue({ state: 'none' })
    await vi.advanceTimersByTimeAsync(RESTORE_PATIENCE_MS)
    expect(useSessionStore().status).toBe('unknown')
    answer()
    await restored

    expect(useSessionStore().user?.id).toBe('u2')
  })

  it('asks once more when the answer was about a replaced account', async () => {
    useCases.restoreSession
      .mockResolvedValueOnce(null)
      .mockImplementationOnce(async () => useSessionStore().lock({ ...USER, id: 'u2' }))

    await ensureSessionRestored()

    expect(useSessionStore()).toMatchObject({ status: 'locked', user: { id: 'u2' } })
  })

  it('never leaves the session undecided', async () => {
    useCases.restoreSession.mockResolvedValue(null)

    await ensureSessionRestored()

    expect(useCases.restoreSession).toHaveBeenCalledTimes(2)
    expect(useSessionStore().status).toBe('signedOut')
  })

  it('leaves the session to the answer of the server', async () => {
    useCases.restoreSession.mockImplementation(async () => useSessionStore().clear(null, true))

    await ensureSessionRestored()

    expect(useSessionStore().status).toBe('signedOut')
  })

  it.each([
    [{ state: 'none' }, UNREACHABLE_NOTICE],
    [{ state: 'expired' }, OFFLINE_EXPIRED_NOTICE],
  ] as const)('says why it cannot unlock when the access is %o', async (access, notice) => {
    useCases.offlineAccess.mockReturnValue(access)
    useCases.restoreSession.mockImplementation(fail('unreachable'))

    await ensureSessionRestored()

    expect(useSessionStore()).toMatchObject({ status: 'signedOut', notice })
  })

  it('does not unlock after any other failure', async () => {
    useCases.restoreSession.mockImplementation(fail('unexpected'))

    await ensureSessionRestored()

    expect(useSessionStore().status).toBe('signedOut')
  })
})
