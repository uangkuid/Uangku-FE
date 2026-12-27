import { useSessionStore } from '@/core/session/sessionStore'
import { refreshAccessToken } from '@/core/session/tokenRefresher'
import { ApiError } from './ApiError'
import { sendRequest, type Envelope, type RequestOptions } from './http'

/**
 * A signed-in request, like an OkHttp client with an `Authenticator`: it sends the access token and,
 * when the server answers 401, refreshes the token once (shared by every request that hit 401 at the
 * same time) and repeats the request once.
 *
 * `/auth/*` endpoints are never refreshed: login answers 400, and refresh and logout handle their
 * own 401 (`docs/api-contract.md` §2.3). The PIN endpoints (`/auth/pin*`) are the exception: they
 * are ordinary signed-in requests, which answer 401 only for the token (a wrong PIN or code is 400).
 *
 * A request belongs to the user who made it. Once the session has another user, or none, its 401 is
 * the answer: it neither refreshes that session nor repeats the request under it.
 */
export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<Envelope<T>> {
  const session = useSessionStore()
  const usedToken = session.accessToken
  const userId = session.user?.id
  const userChanged = () => session.user?.id !== userId

  try {
    return await sendRequest<T>(path, withBearer(options, usedToken))
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || handlesOwn401(path)) {
      throw error
    }
    if (userChanged()) throw error
    // Another request may have refreshed the token while this one was in flight.
    if (!session.accessToken || session.accessToken === usedToken) {
      if ((await refreshAccessToken()) !== 'refreshed') throw error
      if (userChanged()) throw error
    }
    return sendRequest<T>(path, withBearer(options, session.accessToken))
  }
}

function handlesOwn401(path: string): boolean {
  return path.startsWith('/auth/') && !/^\/auth\/pin(\/|$)/.test(path)
}

function withBearer(options: RequestOptions, token: string | null): RequestOptions {
  if (!token) return options
  return { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } }
}
