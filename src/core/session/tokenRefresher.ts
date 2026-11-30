import { ApiError } from '@/core/network/ApiError'
import { sendRequest, WEB_CLIENT_HEADERS } from '@/core/network/http'
import { withAuthLock } from '@/core/platform/authLock'
import { useSessionStore } from './sessionStore'

export type RefreshResult = 'refreshed' | 'signedOut'

/** The 403 a misconfigured server or proxy gives; the cookie is untouched, so it is no sign-out. */
export const ORIGIN_NOT_ALLOWED = 'Origin not allowed'

let inFlight: Promise<RefreshResult> | null = null

/**
 * Trades the refresh cookie for a new access token (`docs/api-contract.md` §2.3). Every caller in
 * this tab shares one request, and the `uangku-auth` lock keeps other tabs from using the same
 * cookie at the same time. The request is never aborted.
 *
 * Resolves `signedOut` (and clears the session) on 401 or an account 403, when the server has
 * already deleted the cookie. Rejects with the `ApiError` on a rejected Origin, 429, 5xx or no
 * network: the session may still be alive, so those are no reason to sign out.
 */
export function refreshAccessToken(): Promise<RefreshResult> {
  inFlight ??= withAuthLock(runRefresh).finally(() => {
    inFlight = null
  })
  return inFlight
}

async function runRefresh(): Promise<RefreshResult> {
  const session = useSessionStore()
  try {
    const { data } = await sendRequest<{ token: string }>('/auth/refresh-token', {
      method: 'POST',
      headers: WEB_CLIENT_HEADERS,
    })
    session.setAccessToken(data.token)
    return 'refreshed'
  } catch (error) {
    if (!(error instanceof ApiError) || !endsSession(error)) throw error
    // An account 403 explains itself; a 401 is just an expired or revoked session.
    session.clear(error.status === 403 ? error.message : null)
    return 'signedOut'
  }
}

function endsSession(error: ApiError) {
  return error.status === 401 || (error.status === 403 && error.message !== ORIGIN_NOT_ALLOWED)
}
