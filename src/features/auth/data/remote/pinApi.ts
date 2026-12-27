import { apiRequest } from '@/core/network/apiClient'
import type { CodeDto } from './dto'

/** The PIN endpoints (`docs/api-contract.md` §4.7). */
export const pinApi = {
  /** Opens a five-minute session, which `sendCode` needs. */
  init() {
    return apiRequest<null>('/auth/pin/init', { method: 'POST' })
  },

  sendCode() {
    return apiRequest<CodeDto>('/otp/send/pin', { method: 'POST' })
  },

  create(body: { pin: string; pin_confirmation: string; uuid: string; otp: string }) {
    return apiRequest<null>('/auth/pin', { method: 'POST', body })
  },
}
