import { ApiError } from './ApiError'
import { reportAnswer, reportNoAnswer } from './connection'

/** Every API response wraps its payload in this envelope (`docs/api-contract.md` §1.3). */
export interface Envelope<T> {
  status: number
  message: string
  data: T
  meta?: PageMeta
}

export interface PageMeta {
  current_page: number
  total_data: number
  total_page: number
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** JSON-encoded, except a `FormData`, which is sent as `multipart/form-data`. */
  body?: unknown
  headers?: Record<string, string>
  /**
   * How long to wait for the whole answer, in milliseconds. Null waits for as long as it takes: for
   * the requests whose answer must not be missed, because they change the session's cookie or the
   * app holds or gets something only once (a new Family Secret Key, a rotation's id).
   */
  timeout?: number | null
}

/** On a bad connection a request may otherwise never end. */
export const REQUEST_TIMEOUT_MS = 30_000
/** An upload takes as long as the file is large. */
export const UPLOAD_TIMEOUT_MS = 120_000

/** Makes the server keep the refresh token in an HttpOnly cookie instead of the body. */
export const WEB_CLIENT_HEADERS = { 'X-Client-Type': 'web' } as const

/**
 * The URL of an API path. The API is at `/api` on the app's own origin unless the build sets
 * `VITE_API_BASE_URL`, e.g. `https://uangku.com/api` for an app served at `app.uangku.com`
 * (`docs/api-contract.md` §1.1).
 */
export function apiUrl(path: string): string {
  const base = import.meta.env.VITE_API_BASE_URL || '/api'
  return `${base.replace(/\/+$/, '')}${path}`
}

/**
 * One request to the API with no session handling: no Bearer token unless `headers` carries one, and
 * no refresh on 401. Use `apiRequest` for signed-in calls.
 *
 * Credentials are always included, so the refresh cookie also reaches an API on another origin of
 * the same site; the backend must then allow this origin with credentials (§1.1).
 *
 * It fails when the HTTP status is not 2xx or the envelope's `status` is 400 or more (§1.4). An
 * envelope `status` of 500 on HTTP 200 is a server error the backend did not catch.
 *
 * An answer that does not arrive in time, or not whole, is no answer (status 0): the server may have
 * done what was asked all the same. Except a 401, which says all there is to say without its body.
 */
export async function sendRequest<T>(
  path: string,
  { method = 'GET', body, headers = {}, timeout }: RequestOptions = {},
): Promise<Envelope<T>> {
  const init: RequestInit = {
    method,
    credentials: 'include',
    headers: { Accept: 'application/json', ...headers },
  }
  if (body instanceof FormData) {
    // No Content-Type: the browser adds `multipart/form-data` with the boundary it chose.
    init.body = body
  } else if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { ...init.headers, 'Content-Type': 'application/json' }
  }

  const limit =
    timeout === undefined
      ? body instanceof FormData
        ? UPLOAD_TIMEOUT_MS
        : REQUEST_TIMEOUT_MS
      : timeout
  const controller = new AbortController()
  const timer = limit === null ? undefined : setTimeout(() => controller.abort(), limit)
  init.signal = controller.signal

  let response: Response | undefined
  let payload: unknown = null
  try {
    response = await fetch(apiUrl(path), init)
    payload = await readJson(response)
  } catch {
    if (response?.status !== 401) {
      reportNoAnswer()
      throw new ApiError(0, 'Network error')
    }
  } finally {
    clearTimeout(timer)
  }
  reportAnswer()

  const envelope = isEnvelope(payload) ? (payload as Envelope<T>) : null
  // A 429 carries Laravel's own `{ message }`, not the envelope.
  const message =
    envelope?.message ?? messageOf(payload) ?? (response.statusText || `HTTP ${response.status}`)

  if (!response.ok) {
    const retryAfter = Number.parseInt(response.headers.get('Retry-After') ?? '', 10)
    throw new ApiError(
      response.status,
      message,
      envelope?.data ?? null,
      Number.isNaN(retryAfter) ? null : retryAfter,
    )
  }
  if (!envelope) throw new ApiError(500, 'Malformed response')
  if (envelope.status >= 400) throw new ApiError(envelope.status, message, envelope.data)
  return envelope
}

/** Null for a body that is not JSON. Fails when the connection broke before all of it arrived. */
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function isEnvelope(payload: unknown): boolean {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    typeof (payload as { status?: unknown }).status === 'number' &&
    'data' in payload
  )
}

function messageOf(payload: unknown): string | null {
  const message = (payload as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : null
}
