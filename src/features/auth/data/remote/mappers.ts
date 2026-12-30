import { UangkuCryptoError } from '@uangku/core-crypto'
import type { User } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import { AuthFailure, type AuthError } from '../../domain/model/AuthError'
import type { DeviceSession } from '../../domain/model/DeviceSession'
import type { Passkey } from '../../domain/model/Passkey'
import type { DeviceSessionDto, PasskeyDto, UserDto } from './dto'

/** The backend's login message for a wrong email, password or Secret Key. */
export const WRONG_CREDENTIALS = 'Wrong email or credentials!'

/** Sign-up messages. The backend has no error codes, so the message is all that tells them apart. */
export const EMAIL_TAKEN = 'Email already taken!'
export const SIGN_UP_EXPIRED = 'Pre-register expired please try again!'
const WRONG_CODE = ['Invalid OTP!', 'Illegal OTP access!']

/** Maps a failed sign-up request (§4.2). Anything not about the sign-up goes to `toAuthError`. */
export function toRegistrationError(error: unknown): AuthError {
  if (!(error instanceof ApiError) || (error.status !== 400 && error.status !== 409)) {
    return toAuthError(error)
  }
  if (error.message === EMAIL_TAKEN) return { kind: 'emailTaken' }
  if (error.status === 409) {
    // Anything but a wrong code ("Pre-register expired…", "Failed to create account…") means the
    // server dropped the code's session.
    return { kind: WRONG_CODE.includes(error.message) ? 'wrongCode' : 'codeExpired' }
  }
  // A 400 with field errors is a validation failure. Without them no code is waiting: none was sent
  // for this session ("Invalid OTP!"), or the session is gone.
  return { kind: error.data === null ? 'codeExpired' : 'unexpected' }
}

/** Maps a failed `POST /user/avatar`: 400 and 413 are the server refusing the picture (§4.8). */
export function toPhotoError(error: unknown): AuthError {
  if (error instanceof ApiError && [400, 413, 422].includes(error.status)) {
    return { kind: 'invalidPhoto' }
  }
  return toAuthError(error)
}

/**
 * Maps a failed request about the account's settings or devices: a 400 is about what was sent, not
 * the credentials it means at sign-in.
 */
export function toSettingError(error: unknown): AuthError {
  if (error instanceof ApiError && error.status === 400) return { kind: 'unexpected' }
  return toAuthError(error)
}

/** Messages of changing the password (§4.5). */
export const WRONG_CURRENT_PASSWORD = 'Wrong current password or secret key!'
/** The code's session is gone: expired, used, or burned by too many wrong guesses. */
const PASSWORD_CODE_GONE = [
  'Change credentials session expired please try again!',
  'Change password session expired please try again!',
  'Too many invalid OTP attempts, please request a new OTP!',
  'OTP session expired, please request a new OTP!',
]
const WRONG_PASSWORD_CODE = ['Invalid OTP!', 'Illegal OTP access!']

/** Maps a failed request of changing the password. Its 400 is not about signing in. */
export function toPasswordError(error: unknown): AuthError {
  if (error instanceof ApiError) {
    if (PASSWORD_CODE_GONE.includes(error.message)) return { kind: 'codeExpired' }
    if (WRONG_PASSWORD_CODE.includes(error.message)) return { kind: 'wrongCode' }
    if (error.message === WRONG_CURRENT_PASSWORD) return { kind: 'wrongPassword' }
    if (error.status === 400) return { kind: 'unexpected' }
  }
  return toAuthError(error)
}

/** PIN messages (§4.7). */
export const PIN_SESSION_EXISTS = 'PIN session already exist'
export const PIN_ALREADY_ENABLED = 'PIN is already enabled'
export const PIN_ALREADY_DISABLED = 'PIN is already disabled'
const WRONG_PIN_CODE = ['Invalid OTP', 'Illegal OTP access!']
/** The code's session is gone: expired, used, or burned by too many wrong guesses. */
const PIN_CODE_GONE = [
  'PIN session expired please try again!',
  'Too many invalid OTP attempts, please request a new OTP!',
  'OTP session expired, please request a new OTP!',
  'Too many invalid PIN attempts, please request a new OTP!',
]

/** The answer's word about the PIN itself (`data.reason`), if it has one. */
function toRefusedPin({ data }: ApiError): AuthError | null {
  const { reason, attempts_left: left } = (data ?? {}) as Record<string, unknown>
  if (reason === 'pin_blocked') return { kind: 'pinBlocked' }
  if (reason !== 'invalid_pin') return null
  return { kind: 'wrongPin', attemptsLeft: typeof left === 'number' ? left : null }
}

/** Maps a failed PIN request (§4.7). Its 400 is about the PIN or the code, not the credentials. */
export function toPinError(error: unknown): AuthError {
  if (error instanceof ApiError) {
    const refused = error.status === 400 ? toRefusedPin(error) : null
    if (refused) return refused
    // Without a reason: the account has the PIN on and none stored (an old admin reset).
    if (error.message === 'Invalid PIN') return { kind: 'wrongPin', attemptsLeft: null }
    if (WRONG_PIN_CODE.includes(error.message)) return { kind: 'wrongCode' }
    if (PIN_CODE_GONE.includes(error.message)) return { kind: 'codeExpired' }
    if (error.status === 400) return { kind: 'unexpected' }
  }
  return toAuthError(error)
}

/**
 * Maps a failed request or crypto call of unlocking with the PIN (§4.7). The server has checked the
 * PIN before the sealed key is opened, so one that does not open can never be used again.
 */
export function toPinUnlockError(error: unknown): AuthError {
  if (error instanceof ApiError && (error.status === 400 || error.status === 410)) {
    const refused = toRefusedPin(error)
    if (refused?.kind === 'pinBlocked') return refused
    if (error.status === 410) return { kind: 'pinUnlockGone' }
    return refused ?? { kind: 'unexpected' }
  }
  if (
    error instanceof UangkuCryptoError &&
    ['INTEGRITY_CHECK_FAILURE', 'INVALID_CIPHERTEXT_FORMAT'].includes(error.code)
  ) {
    return { kind: 'pinUnlockGone' }
  }
  return toAuthError(error)
}

/** The server knows no such passkey, or not for this account (§4.13). */
export function isUnknownPasskey(error: unknown): boolean {
  return error instanceof ApiError && error.status === 410
}

/** Maps a failed dialog, request or crypto call of using a passkey (§4.13). */
export function toPasskeyError(error: unknown): AuthError {
  if (error instanceof AuthFailure) return error.error
  if (isUnknownPasskey(error)) return { kind: 'passkeyUnknown' }
  if (error instanceof ApiError) {
    const reason = (error.data as { reason?: unknown } | null)?.reason
    if (reason === 'passkey_unavailable') return { kind: 'passkeyUnavailable' }
    // Also a request that did not validate: neither says anything about a password.
    if (error.status === 400 && error.data !== null) return { kind: 'passkeyFailed' }
    return toAuthError(error)
  }
  // The dialog: closed, timed out, or refused by the browser or the authenticator.
  if (error instanceof DOMException) return { kind: 'passkeyFailed' }
  // The server verified the passkey, yet what it gave does not open what was sealed for it.
  if (error instanceof UangkuCryptoError && error.code === 'INTEGRITY_CHECK_FAILURE') {
    return { kind: 'passkeyCannotUnlock' }
  }
  return toAuthError(error)
}

const MANAGE_PASSKEY_REASONS: Record<string, AuthError> = {
  invalid_credentials: { kind: 'wrongPassword' },
  code_invalid: { kind: 'wrongCode' },
  code_expired: { kind: 'codeExpired' },
  code_burned: { kind: 'codeBurned' },
  passkey_exists: { kind: 'passkeyExists' },
  passkey_limit: { kind: 'passkeyLimit' },
}

/** Maps a failed dialog, request or crypto call of adding, renaming or removing one (§4.13). */
export function toManagePasskeyError(error: unknown): AuthError {
  if (error instanceof ApiError) {
    const reason = String((error.data as { reason?: unknown } | null)?.reason)
    const known = MANAGE_PASSKEY_REASONS[reason]
    if (known) return known
    // Any other 400 is about what was sent, not the credentials it means at sign-in.
    if (error.status === 400 && reason !== 'passkey_invalid') return { kind: 'unexpected' }
  }
  if (error instanceof DOMException) {
    if (error.name === 'InvalidStateError') return { kind: 'passkeyExists' }
    // The authenticator cannot keep a passkey, or cannot verify its user.
    if (['ConstraintError', 'NotSupportedError'].includes(error.name)) {
      return { kind: 'passkeyCannotUnlock' }
    }
  }
  return toPasskeyError(error)
}

export function toPasskey(dto: PasskeyDto): Passkey {
  return {
    id: dto.id,
    name: dto.name,
    addedAt: toTime(dto.created_at),
    lastUsedAt: toTime(dto.last_used_at),
  }
}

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

export function toDeviceSession(dto: DeviceSessionDto): DeviceSession {
  return {
    id: dto.id,
    name: dto.device_name,
    type: dto.device_type,
    current: dto.is_current,
    signedInAt: toTime(dto.signed_in_at),
    lastActiveAt: toTime(dto.last_active_at),
  }
}

function toTime(value: string | null): number | null {
  const time = value ? Date.parse(value) : NaN
  return Number.isNaN(time) ? null : time
}

/** Maps a request or crypto failure to an `AuthError` (`docs/api-contract.md` §1.5, §3.1, §4.3). */
export function toAuthError(error: unknown): AuthError {
  if (error instanceof AuthFailure) return error.error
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
    // The server answered with public keys that do not match the account's private keys.
    case 'KEY_MISMATCH':
      return { kind: 'keysUnreadable' }
    case 'NOT_AVAILABLE':
      return { kind: 'unsupportedBrowser' }
    default:
      return { kind: 'unexpected' }
  }
}
