import { apiRequest } from '@/core/network/apiClient'
import { sendRequest, WEB_CLIENT_HEADERS } from '@/core/network/http'
import type {
  AvatarDto,
  CodeDto,
  LoginDto,
  RegisterDto,
  RegisterRequestDto,
  SaltDto,
  UserDto,
} from './dto'

/** The auth endpoints, like a Retrofit service interface. */
export const authApi = {
  preRegister(email: string) {
    return sendRequest<{ email: string }>('/auth/pre-register', { method: 'POST', body: { email } })
  },

  sendRegisterCode(email: string) {
    return sendRequest<CodeDto>('/otp/send/register', { method: 'POST', body: { email } })
  },

  register(body: RegisterRequestDto) {
    return sendRequest<RegisterDto>('/auth/register', {
      method: 'POST',
      body,
      headers: WEB_CLIENT_HEADERS,
      timeout: null,
    })
  },

  salt(email: string, timeout?: number) {
    return sendRequest<SaltDto>('/auth/salt', { method: 'POST', body: { email }, timeout })
  },

  login(email: string, authKey: string) {
    return sendRequest<LoginDto>('/auth/login', {
      method: 'POST',
      body: { email, auth_key: authKey },
      headers: WEB_CLIENT_HEADERS,
      timeout: null,
    })
  },

  /** Sends `token` itself: logout handles its own 401 instead of the automatic refresh. */
  logout(token: string) {
    return sendRequest<null>('/auth/logout', {
      method: 'POST',
      headers: { ...WEB_CLIENT_HEADERS, Authorization: `Bearer ${token}` },
      timeout: null,
    })
  },
}

export const userApi = {
  profile() {
    return apiRequest<UserDto>('/user')
  },

  /** `PUT /user`: the name is not encrypted (§4.8). */
  updateName(name: string) {
    return apiRequest<{ name: string }>('/user', { method: 'PUT', body: { name } })
  },

  /** `PUT /user/date`: `date` is an envelope, the server stores it as it is (§4.8). */
  updateDate(date: string) {
    return apiRequest<null>('/user/date', { method: 'PUT', body: { date } })
  },

  /** `POST /user/avatar`: the picture is the `avatar` field of a multipart form (§4.8). */
  uploadAvatar(photo: Blob) {
    const form = new FormData()
    form.append('avatar', photo, 'avatar.jpg')
    return apiRequest<AvatarDto>('/user/avatar', { method: 'POST', body: form })
  },

  /** With an explicit token and no automatic refresh, for use inside the auth lock. */
  profileWith(token: string) {
    return sendRequest<UserDto>('/user', { headers: { Authorization: `Bearer ${token}` } })
  },
}
