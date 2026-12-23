import { vi } from 'vitest'

export interface FakeResponse {
  status?: number
  body?: unknown
  headers?: Record<string, string>
}

/** A JSON `Response`, as the backend would send it. */
export function jsonResponse({ status = 200, body = null, headers = {} }: FakeResponse) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

export function envelope(data: unknown, status = 200, message = 'OK') {
  return { status, message, data }
}

/** Stubs `fetch` with a handler per call; returns the mock to inspect the calls. */
export function stubFetch(handler: (path: string, init: RequestInit) => FakeResponse | Error) {
  const fetchMock = vi.fn<typeof fetch>(async (input, init = {}) => {
    const result = handler(String(input), init)
    if (result instanceof Error) throw result
    return jsonResponse(result)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

export function headersOf(init: RequestInit | undefined) {
  return (init?.headers ?? {}) as Record<string, string>
}

/** An unsigned JWT for `userId`, as the client reads one. */
export function tokenFor(userId: string): string {
  return ['{"alg":"HS256"}', JSON.stringify({ sub: userId })].map(btoa).join('.') + '.signature'
}
