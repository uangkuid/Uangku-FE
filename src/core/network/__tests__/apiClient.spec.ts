import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { apiRequest } from '../apiClient'
import { ApiError } from '../ApiError'
import { envelope, headersOf, stubFetch } from './fakeFetch'

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().setAccessToken('old')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A server where `old` has expired and refresh hands out `new`. */
function serverWithExpiredToken(refresh: () => { status: number; body: unknown } = okRefresh) {
  return stubFetch((path, init) => {
    if (path === '/api/auth/refresh-token') return refresh()
    const token = headersOf(init).Authorization
    return token === 'Bearer new'
      ? { body: envelope({ path }) }
      : { status: 401, body: envelope(null, 401, 'Unauthenticated.') }
  })
}

function okRefresh() {
  return { status: 200, body: envelope({ token: 'new' }) }
}

function calls(fetchMock: ReturnType<typeof stubFetch>, path: string) {
  return fetchMock.mock.calls.filter(([url]) => url === path).length
}

describe('apiRequest', () => {
  it('sends the access token', async () => {
    const fetchMock = stubFetch(() => ({ body: envelope({}) }))

    await apiRequest('/user')

    expect(headersOf(fetchMock.mock.calls[0]![1]).Authorization).toBe('Bearer old')
  })

  it('refreshes the token on 401 and repeats the request once', async () => {
    const fetchMock = serverWithExpiredToken()

    const result = await apiRequest<{ path: string }>('/user')

    expect(result.data.path).toBe('/api/user')
    expect(useSessionStore().accessToken).toBe('new')
    expect(calls(fetchMock, '/api/auth/refresh-token')).toBe(1)
    expect(calls(fetchMock, '/api/user')).toBe(2)
  })

  it('shares one refresh among requests that hit 401 together', async () => {
    const fetchMock = serverWithExpiredToken()

    await Promise.all([apiRequest('/user'), apiRequest('/wallet'), apiRequest('/family/1')])

    expect(calls(fetchMock, '/api/auth/refresh-token')).toBe(1)
  })

  it('never refreshes for /auth endpoints', async () => {
    const fetchMock = serverWithExpiredToken()

    await expect(apiRequest('/auth/pin/verify', { method: 'POST' })).rejects.toBeInstanceOf(
      ApiError,
    )
    expect(calls(fetchMock, '/api/auth/refresh-token')).toBe(0)
  })

  it('gives up with the 401 and signs out when the refresh is refused', async () => {
    serverWithExpiredToken(() => ({ status: 401, body: envelope(null, 401, 'Invalid') }))

    await expect(apiRequest('/user')).rejects.toMatchObject({ status: 401 })
    expect(useSessionStore().status).toBe('signedOut')
  })
})
