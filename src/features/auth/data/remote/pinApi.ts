import { apiRequest } from '@/core/network/apiClient'
import { REQUEST_TIMEOUT_MS } from '@/core/network/http'
import type { CodeDto, PinDeviceDto, PinUnlockDto } from './dto'

/** The sheet waits on these, so an expired token must not leave it waiting for good. */
const options = { method: 'POST', refreshWait: REQUEST_TIMEOUT_MS } as const

/** Signing out waits for it, so it gives up soon: the server forgets the device by itself in time. */
const REMOVE_TIMEOUT_MS = 5_000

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

  /** Turns the PIN off, and ends every device's unlock with it. */
  remove(body: { pin: string; uuid: string; otp: string }) {
    return apiRequest<null>('/auth/pin', { ...options, method: 'DELETE', body })
  },

  /** Enrols this device for unlocking with the PIN. */
  addDevice(pin: string) {
    return apiRequest<PinDeviceDto>('/auth/pin/devices', { ...options, body: { pin } })
  },

  unlock(deviceId: string, pin: string) {
    return apiRequest<PinUnlockDto>(`/auth/pin/devices/${deviceId}/unlock`, {
      ...options,
      body: { pin },
    })
  },

  removeDevice(deviceId: string) {
    return apiRequest<null>(`/auth/pin/devices/${deviceId}`, {
      method: 'DELETE',
      timeout: REMOVE_TIMEOUT_MS,
      refreshWait: REMOVE_TIMEOUT_MS,
    })
  },
}
