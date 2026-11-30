import { apiRequest } from '@/core/network/apiClient'
import { sendRequest, WEB_CLIENT_HEADERS } from '@/core/network/http'
import type { LoginDto, SaltDto, UserDto } from './dto'

/** The auth endpoints, like a Retrofit service interface. */
export const authApi = {
  salt(email: string) {
    return sendRequest<SaltDto>('/auth/salt', { method: 'POST', body: { email } })
  },

  login(email: string, authKey: string) {
    return sendRequest<LoginDto>('/auth/login', {
      method: 'POST',
      body: { email, auth_key: authKey },
      headers: WEB_CLIENT_HEADERS,
    })
  },

  /** Sends `token` itself: logout handles its own 401 instead of the automatic refresh. */
  logout(token: string) {
    return sendRequest<null>('/auth/logout', {
      method: 'POST',
      headers: { ...WEB_CLIENT_HEADERS, Authorization: `Bearer ${token}` },
    })
  },
}

export const userApi = {
  profile() {
    return apiRequest<UserDto>('/user')
  },

  /** With an explicit token and no automatic refresh, for use inside the auth lock. */
  profileWith(token: string) {
    return sendRequest<UserDto>('/user', { headers: { Authorization: `Bearer ${token}` } })
  },
}
