import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { envelope, headersOf, stubFetch } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '../sessionStore'
import { refreshAccessToken } from '../tokenRefresher'

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().lock({
    id: 'u1',
    name: 'Budi',
    email: 'budi@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function refreshAnswers(status: number, body: unknown) {
  return stubFetch(() => ({ status, body }))
}

describe('refreshAccessToken', () => {
  it('posts as the web client, with no body, and keeps the new token', async () => {
    const fetchMock = refreshAnswers(200, envelope({ token: 'fresh' }))

    await expect(refreshAccessToken()).resolves.toBe('refreshed')

    const [path, init] = fetchMock.mock.calls[0]!
    expect(path).toBe('/api/auth/refresh-token')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBeUndefined()
    expect(headersOf(init)['X-Client-Type']).toBe('web')
    expect(useSessionStore().accessToken).toBe('fresh')
  })

  it('signs out on 401', async () => {
    refreshAnswers(401, envelope(null, 401, 'Invalid refresh token'))

    await expect(refreshAccessToken()).resolves.toBe('signedOut')
    expect(useSessionStore().status).toBe('signedOut')
    expect(useSessionStore().notice).toBeNull()
  })

  it('signs out a blocked account with its message', async () => {
    const message = 'Akun Anda telah dinonaktifkan. Silakan hubungi dukungan.'
    refreshAnswers(403, envelope(null, 403, message))

    await expect(refreshAccessToken()).resolves.toBe('signedOut')
    expect(useSessionStore().notice).toBe(message)
  })

  it.each([
    ['a rejected origin', 403, envelope(null, 403, 'Origin not allowed')],
    ['a rate limit', 429, { message: 'Too Many Attempts.' }],
    ['a server error', 500, envelope(null, 500, 'Error')],
  ])('keeps the session on %s', async (_name, status, body) => {
    refreshAnswers(status, body)

    await expect(refreshAccessToken()).rejects.toMatchObject({ status })
    expect(useSessionStore().status).toBe('locked')
  })

  it('makes one request for callers that ask at once', async () => {
    const fetchMock = refreshAnswers(200, envelope({ token: 'fresh' }))

    await Promise.all([refreshAccessToken(), refreshAccessToken()])

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('runs under the cross-tab lock when Web Locks exist', async () => {
    const request = vi.fn<(name: string, task: () => Promise<unknown>) => Promise<unknown>>(
      (_name, task) => task(),
    )
    vi.stubGlobal('navigator', { ...navigator, locks: { request } })
    refreshAnswers(200, envelope({ token: 'fresh' }))

    await refreshAccessToken()

    expect(request).toHaveBeenCalledWith('uangku-auth', expect.any(Function))
  })
})
