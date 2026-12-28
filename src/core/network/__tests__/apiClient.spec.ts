import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { apiRequest } from '../apiClient'
import { ApiError } from '../ApiError'
import { envelope, headersOf, jsonResponse, stubFetch, tokenFor } from './fakeFetch'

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

function user(id: string): User {
  return { id, name: id, email: `${id}@email.com`, avatar: null, isPinEnabled: false, family: null }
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

  it('never refreshes for the /auth endpoints that handle their own 401', async () => {
    const fetchMock = serverWithExpiredToken()

    await expect(apiRequest('/auth/login', { method: 'POST' })).rejects.toBeInstanceOf(ApiError)
    expect(calls(fetchMock, '/api/auth/refresh-token')).toBe(0)
  })

  it.each(['/auth/pin', '/auth/pin/init', '/auth/pre-change-password', '/auth/change-password'])(
    'refreshes for %s',
    async (path) => {
      const fetchMock = serverWithExpiredToken()

      await apiRequest(path, { method: 'POST' })

      expect(calls(fetchMock, '/api/auth/refresh-token')).toBe(1)
      expect(calls(fetchMock, `/api${path}`)).toBe(2)
    },
  )

  it('gives up on a refresh that takes too long, and never repeats the request', async () => {
    vi.useFakeTimers()
    let answer!: (response: Response) => void
    const fetchMock = vi.fn<typeof fetch>((input) =>
      String(input) === '/api/auth/refresh-token'
        ? new Promise<Response>((resolve) => (answer = resolve))
        : Promise.resolve(jsonResponse({ status: 401, body: envelope(null, 401, 'Expired') })),
    )
    vi.stubGlobal('fetch', fetchMock)

    const request = apiRequest('/auth/pin', { method: 'POST', refreshWait: 30_000 })
    const failure = request.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await failure).toMatchObject({ status: 0 })
    answer(jsonResponse({ body: envelope({ token: 'new' }) }))
    await vi.advanceTimersByTimeAsync(0)

    // The refresh ran to its end all the same, and its token is kept.
    expect(useSessionStore().accessToken).toBe('new')
    expect(calls(fetchMock, '/api/auth/pin')).toBe(1)
    vi.useRealTimers()
  })

  it('neither refreshes nor repeats once the user has signed out', async () => {
    const session = useSessionStore()
    session.unlock(user('a'))
    const fetchMock = serverWithExpiredToken()

    const request = apiRequest('/user')
    session.clear()

    await expect(request).rejects.toMatchObject({ status: 401 })
    expect(calls(fetchMock, '/api/auth/refresh-token')).toBe(0)
    expect(calls(fetchMock, '/api/user')).toBe(1)
  })

  it('does not repeat a request for the user who took over during the refresh', async () => {
    const session = useSessionStore()
    session.unlock(user('a'))
    const fetchMock = serverWithExpiredToken(() => {
      session.unlock(user('b'))
      return okRefresh()
    })

    await expect(apiRequest('/user')).rejects.toMatchObject({ status: 401 })
    expect(calls(fetchMock, '/api/user')).toBe(1)
  })

  it("does not repeat a request with another account's token, before this tab knows of it", async () => {
    useSessionStore().unlock(user('a'))
    const fetchMock = serverWithExpiredToken(() => ({
      status: 200,
      body: envelope({ token: tokenFor('b') }),
    }))

    await expect(apiRequest('/transaction', { method: 'POST' })).rejects.toMatchObject({
      status: 401,
    })
    expect(calls(fetchMock, '/api/transaction')).toBe(1)
  })

  it('gives up with the 401 and signs out when the refresh is refused', async () => {
    serverWithExpiredToken(() => ({ status: 401, body: envelope(null, 401, 'Invalid') }))

    await expect(apiRequest('/user')).rejects.toMatchObject({ status: 401 })
    expect(useSessionStore().status).toBe('signedOut')
  })
})
