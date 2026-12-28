import { apiRequest } from '@/core/network/apiClient'
import { REQUEST_TIMEOUT_MS } from '@/core/network/http'
import type { CodeDto, ChangePasswordRequestDto } from './dto'

/** The sheet waits on these, so an expired token must not leave it waiting for good. */
const options = { method: 'POST', refreshWait: REQUEST_TIMEOUT_MS } as const

/** The endpoints of changing the password (`docs/api-contract.md` §4.5). */
export const passwordApi = {
  /** Opens a five-minute session, which `sendCode` and `change` need. */
  init() {
    return apiRequest<null>('/auth/pre-change-password', options)
  },

  sendCode() {
    return apiRequest<CodeDto>('/otp/send/change-password', options)
  },

  /**
   * Ends every session, this one too. No timeout: it clears the session cookie, and giving up on an
   * answer would not stop the server from making the change.
   */
  change(body: ChangePasswordRequestDto) {
    return apiRequest<null>('/auth/change-password', { ...options, body, timeout: null })
  },
}
