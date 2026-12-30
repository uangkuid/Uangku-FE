import { apiRequest } from '@/core/network/apiClient'
import { REQUEST_TIMEOUT_MS, sendRequest, WEB_CLIENT_HEADERS } from '@/core/network/http'
import type { PasskeyAssertionJson, PasskeyAttestationJson } from '@/core/platform/webauthn'
import type {
  CodeDto,
  PasskeyChallengeDto,
  PasskeyCreationDto,
  PasskeyDto,
  PasskeyLoginDto,
  PasskeyVaultDto,
} from './dto'

/** The screens wait on these, so an expired token must not leave them waiting for good. */
const signedIn = { method: 'POST', refreshWait: REQUEST_TIMEOUT_MS } as const

/** The passkey endpoints of signing in and unlocking (`docs/api-contract.md` §4.13). */
export const passkeyApi = {
  loginOptions() {
    return sendRequest<PasskeyChallengeDto>('/auth/passkey/login/options', { method: 'POST' })
  },

  /** `canUnlock` false starts no session: the server only says whose passkey it is. */
  login(challengeId: string, credential: PasskeyAssertionJson, canUnlock: boolean) {
    return sendRequest<PasskeyLoginDto | { email: string }>('/auth/passkey/login', {
      method: 'POST',
      body: { challenge_id: challengeId, credential, can_unlock: canUnlock },
      headers: WEB_CLIENT_HEADERS,
      timeout: null,
    })
  },

  unlockOptions() {
    return apiRequest<PasskeyChallengeDto>('/auth/passkey/unlock/options', signedIn)
  },

  unlock(challengeId: string, credential: PasskeyAssertionJson) {
    return apiRequest<PasskeyVaultDto>('/auth/passkey/unlock', {
      ...signedIn,
      body: { challenge_id: challengeId, credential },
    })
  },
}

/** The passkeys of the signed-in account (`docs/api-contract.md` §4.13). */
export const managePasskeyApi = {
  list() {
    return apiRequest<{ passkeys: PasskeyDto[]; max: number }>('/user/passkeys', {
      refreshWait: REQUEST_TIMEOUT_MS,
    })
  },

  sendAddCode(authKey: string) {
    return apiRequest<CodeDto>('/user/passkeys/code', { ...signedIn, body: { auth_key: authKey } })
  },

  /** The code, or the grant that an earlier answer gave for it. */
  creationOptions(allowedBy: { otp: string; uuid: string } | { grant: string }) {
    return apiRequest<PasskeyCreationDto>('/user/passkeys/options', {
      ...signedIn,
      body: allowedBy,
    })
  },

  create(body: {
    challenge_id: string
    credential: PasskeyAttestationJson
    name: string
    wrapped_private_key: string
    wrapped_sign_private_key: string
  }) {
    return apiRequest<PasskeyDto>('/user/passkeys', { ...signedIn, body })
  },

  rename(id: string, name: string) {
    return apiRequest<PasskeyDto>(`/user/passkeys/${id}`, {
      ...signedIn,
      method: 'PUT',
      body: { name },
    })
  },

  sendRemoveCode(id: string) {
    return apiRequest<CodeDto>(`/user/passkeys/${id}/code`, signedIn)
  },

  remove(id: string, otp: string, uuid: string) {
    return apiRequest<null>(`/user/passkeys/${id}`, {
      ...signedIn,
      method: 'DELETE',
      body: { otp, uuid },
    })
  },
}
