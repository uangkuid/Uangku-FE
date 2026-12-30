import { apiRequest } from '@/core/network/apiClient'
import { REQUEST_TIMEOUT_MS, sendRequest, WEB_CLIENT_HEADERS } from '@/core/network/http'
import type { PasskeyAssertionJson } from '@/core/platform/webauthn'
import type { PasskeyChallengeDto, PasskeyLoginDto, PasskeyVaultDto } from './dto'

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
