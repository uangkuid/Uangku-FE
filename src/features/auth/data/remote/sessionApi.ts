import { apiRequest } from '@/core/network/apiClient'
import { REQUEST_TIMEOUT_MS } from '@/core/network/http'
import type { DeviceSessionDto } from './dto'

/** The sheet waits on these, so an expired token must not leave it waiting for good. */
const options = { refreshWait: REQUEST_TIMEOUT_MS }

/** The endpoints of the signed-in devices (`docs/api-contract.md` §4.4). */
export const sessionApi = {
  list() {
    return apiRequest<DeviceSessionDto[]>('/user/sessions', options)
  },

  signOut(id: string) {
    return apiRequest<null>(`/user/sessions/${encodeURIComponent(id)}`, {
      ...options,
      method: 'DELETE',
    })
  },

  signOutOthers() {
    return apiRequest<{ revoked: number }>('/user/sessions', { ...options, method: 'DELETE' })
  },
}
