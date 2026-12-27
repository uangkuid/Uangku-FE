import { apiRequest } from '@/core/network/apiClient'
import { REQUEST_TIMEOUT_MS } from '@/core/network/http'
import type { CodeDto } from './dto'

/** The sheet waits on these, so an expired token must not leave it waiting for good. */
const options = { method: 'POST', refreshWait: REQUEST_TIMEOUT_MS } as const

/** The PIN endpoints (`docs/api-contract.md` §4.7). */
export const pinApi = {
  /** Opens a five-minute session, which `sendCode` needs. */
  init() {
    return apiRequest<null>('/auth/pin/init', options)
  },

  sendCode() {
    return apiRequest<CodeDto>('/otp/send/pin', options)
  },

  create(body: { pin: string; pin_confirmation: string; uuid: string; otp: string }) {
    return apiRequest<null>('/auth/pin', { ...options, body })
  },
}
