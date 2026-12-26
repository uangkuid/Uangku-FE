import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../ApiError'
import { connection, reportAnswer, reportDevice } from '../connection'
import { REQUEST_TIMEOUT_MS, sendRequest } from '../http'
import { envelope, headersOf, stubFetch } from './fakeFetch'

afterEach(() => {
  vi.useRealTimers()
  reportAnswer()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error as ApiError
  }
  throw new Error('expected the request to fail')
}

describe('sendRequest', () => {
  it('calls an API on another origin when the build sets its base URL', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://uangku.com/api/')
    const fetchMock = stubFetch(() => ({ body: envelope(null) }))

    await sendRequest('/user')

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('https://uangku.com/api/user')
    expect(init?.credentials).toBe('include')
  })

  it('sends JSON to /api with credentials and returns the envelope', async () => {
    const fetchMock = stubFetch(() => ({ body: envelope({ salt: 'abc' }) }))

    const result = await sendRequest('/auth/salt', { method: 'POST', body: { email: 'a@b.co' } })

    expect(result.data).toEqual({ salt: 'abc' })
    const [path, init] = fetchMock.mock.calls[0]!
    expect(path).toBe('/api/auth/salt')
    expect(init?.credentials).toBe('include')
    expect(init?.body).toBe('{"email":"a@b.co"}')
    expect(headersOf(init)).toMatchObject({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    })
  })

  it('sends a FormData as it is, without a Content-Type of its own', async () => {
    const fetchMock = stubFetch(() => ({ body: envelope(null) }))
    const form = new FormData()
    form.append('avatar', new Blob(['x'], { type: 'image/jpeg' }), 'avatar.jpg')

    await sendRequest('/user/avatar', { method: 'POST', body: form })

    const [, init] = fetchMock.mock.calls[0]!
    expect(init?.body).toBe(form)
    expect(headersOf(init)).not.toHaveProperty('Content-Type')
  })

  it('fails with the HTTP status and the field errors of a validation error', async () => {
    stubFetch(() => ({ status: 400, body: envelope({ email: ['required'] }, 400, 'Failed') }))

    const error = await failure(sendRequest('/auth/login'))

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(400)
    expect(error.message).toBe('Failed')
    expect(error.data).toEqual({ email: ['required'] })
  })

  it('treats an envelope status of 500 on HTTP 200 as a server error', async () => {
    stubFetch(() => ({ body: envelope('SQLSTATE…', 500, 'Error') }))

    expect((await failure(sendRequest('/wallet'))).status).toBe(500)
  })

  it('reads Retry-After from a 429, whose body is not an envelope', async () => {
    stubFetch(() => ({
      status: 429,
      body: { message: 'Too Many Attempts.' },
      headers: { 'Retry-After': '42' },
    }))

    const error = await failure(sendRequest('/auth/login'))

    expect(error.status).toBe(429)
    expect(error.retryAfter).toBe(42)
    expect(error.message).toBe('Too Many Attempts.')
  })

  it('reports no network as status 0', async () => {
    stubFetch(() => new TypeError('Failed to fetch'))

    const error = await failure(sendRequest('/user'))

    expect(error.status).toBe(0)
    expect(error.isNetworkError).toBe(true)
    expect(connection.value).toBe('unreachable')
  })

  /** A `fetch` that only ends when it is aborted. */
  const hang = () =>
    vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
        }),
    )

  it('gives up on an answer that does not come', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', hang())

    const failed = failure(sendRequest('/wallet'))
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)

    expect((await failed).status).toBe(0)
  })

  it('waits as long as it takes when told to', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', hang())
    const settled = vi.fn<() => void>()

    void sendRequest('/auth/refresh-token', { timeout: null }).catch(settled)
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS * 10)

    expect(settled).not.toHaveBeenCalled()
  })

  it('takes an answer that breaks off for none, except a 401', async () => {
    let status = 400
    const broken = () =>
      new ReadableStream({ start: (controller) => controller.error(new TypeError('broken')) })
    vi.stubGlobal('fetch', async () => new Response(broken(), { status }))

    expect((await failure(sendRequest('/transaction'))).status).toBe(0)

    status = 401
    expect((await failure(sendRequest('/auth/refresh-token'))).status).toBe(401)
    expect(connection.value).toBe('online')
  })

  it('counts any answer as a connection, even when the device says it has none', async () => {
    reportDevice(false)
    expect(connection.value).toBe('offline')
    stubFetch(() => ({ status: 500, body: envelope(null, 500) }))

    await failure(sendRequest('/wallet'))

    expect(connection.value).toBe('online')
  })
})
