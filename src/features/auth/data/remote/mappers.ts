import { UangkuCryptoError } from '@uangku/core-crypto'
import type { User } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import type { AuthError } from '../../domain/model/AuthError'
import type { UserDto } from './dto'

/** The backend's login message for a wrong email, password or Secret Key. */
export const WRONG_CREDENTIALS = 'Wrong email or credentials!'

export function toUser(dto: UserDto): User {
  return {
    id: dto.id,
    name: dto.name,
    email: dto.email,
    avatar: dto.avatar,
    // The database sends 0 or 1.
    isPinEnabled: Boolean(dto.config?.is_pin_enabled),
    family: dto.family ? { id: dto.family.id, role: dto.family.role } : null,
  }
}

/** Maps a request or crypto failure to an `AuthError` (`docs/api-contract.md` §1.5, §3.1, §4.3). */
export function toAuthError(error: unknown): AuthError {
  if (error instanceof ApiError) return fromApiError(error)
  if (error instanceof UangkuCryptoError) return fromCryptoError(error.code)
  return { kind: 'unexpected' }
}

function fromApiError(error: ApiError): AuthError {
  switch (error.status) {
    case 400:
      if (error.message === WRONG_CREDENTIALS) return { kind: 'invalidCredentials' }
      // "User key not found!": the account has no key data to unlock.
      if (error.message === 'User key not found!') return { kind: 'keysUnreadable' }
      // A blocked account is refused at login with 400 and an Indonesian message.
      if (error.data === null) return { kind: 'accountDisabled', message: error.message }
      return { kind: 'invalidCredentials' }
    case 403:
      return error.message === 'Origin not allowed'
        ? { kind: 'unreachable' }
        : { kind: 'accountDisabled', message: error.message }
    case 429:
      return { kind: 'rateLimited', retryAfter: error.retryAfter }
    default:
      return error.status === 0 || error.status >= 500
        ? { kind: 'unreachable' }
        : { kind: 'unexpected' }
  }
}

function fromCryptoError(code: string): AuthError {
  switch (code) {
    case 'INVALID_SECRET_KEY_FORMAT':
      return { kind: 'invalidSecretKey' }
    case 'INTEGRITY_CHECK_FAILURE':
    case 'DECRYPTION_FAILURE':
    case 'INVALID_CIPHERTEXT_FORMAT':
    case 'UNSUPPORTED_VERSION':
      return { kind: 'keysUnreadable' }
    case 'NOT_AVAILABLE':
      return { kind: 'unsupportedBrowser' }
    default:
      return { kind: 'unexpected' }
  }
}
