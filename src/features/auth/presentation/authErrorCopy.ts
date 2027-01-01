import type { PasskeyPurpose } from '../domain/PasskeyRepository'
import { AuthFailure, type AuthError } from '../domain/model/AuthError'

export const UNREACHABLE_NOTICE = "We couldn't reach Orata. Check your connection and try again."

export const OFFLINE_EXPIRED_NOTICE =
  "It's been over 30 days since this device last connected. Go online to sign in."

/** Why a use case threw; anything that is not an `AuthFailure` is unexpected. */
export function reasonOf(error: unknown): AuthError {
  return error instanceof AuthFailure ? error.error : { kind: 'unexpected' }
}

/** The message of a failed passkey, by what it was used for. */
export function passkeyErrorMessage(error: AuthError, purpose: PasskeyPurpose): string {
  if (error.kind === 'rateLimited') return 'Too many tries. Wait a minute, then try again.'
  if (purpose === 'unlock') {
    if (error.kind === 'passkeyFailed') {
      return "Your passkey didn't work. Try again, or use your password."
    }
    if (error.kind === 'passkeyUnknown') {
      return 'That passkey no longer works with Orata. Unlock another way.'
    }
    if (error.kind === 'passkeyCannotUnlock') {
      return "This passkey can't open your data here. Unlock another way."
    }
  }
  return authErrorMessage(error)
}

/** The message the sign-in and sign-up screens show for each failure. */
export function authErrorMessage(error: AuthError, usedRememberedKey = false): string {
  switch (error.kind) {
    case 'emailTaken':
      return 'This email already has an account. Sign in instead.'
    case 'wrongCode':
      return "That code isn't right. Check the email and try again."
    case 'wrongPassword':
      return 'Current password is incorrect.'
    case 'changeUnconfirmed':
      return "We couldn't confirm the change. Keep both Secret Keys for now. If you're signed out, try the new one first, then the old one."
    case 'codeExpired':
      return "This code can't be used anymore. Request a new one."
    case 'codeBurned':
      return 'Too many wrong codes. Send a new one to continue.'
    case 'invalidCredentials':
      return usedRememberedKey
        ? 'Email, password or the Secret Key saved on this device is incorrect. If you changed your Secret Key, use another one.'
        : 'Email, password or Secret Key is incorrect.'
    case 'wrongOffline':
      return 'Password or Secret Key is incorrect. If you changed them on another device, use the old ones or go online first.'
    case 'secretKeyNeeded':
      return "We couldn't reach Orata. Enter your Secret Key to unlock without a connection."
    case 'wrongPin':
      if (error.attemptsLeft === null) return "That PIN isn't right. Try again."
      return error.attemptsLeft === 1
        ? "That PIN isn't right. You have 1 try left."
        : `That PIN isn't right. You have ${error.attemptsLeft} tries left.`
    case 'pinBlocked':
      return 'Too many wrong PINs. Sign in with your password to use your PIN again.'
    case 'pinUnlockGone':
      return "Your PIN can't unlock this device anymore. Enter your password instead."
    case 'passkeyFailed':
      return "Passkey sign-in didn't finish. Try again, or use your email."
    case 'passkeyUnknown':
      return 'That passkey no longer works with Orata. Sign in with your email instead.'
    case 'passkeyCannotUnlock':
      return "This passkey can't open your data here. Sign in with your email instead."
    case 'passkeyUnavailable':
      return "Passkeys aren't available right now. Use your password instead."
    case 'passkeyExists':
      return 'This device or password manager already has a passkey for your account.'
    case 'passkeyLimit':
      return 'You have as many passkeys as you can have. Remove one to add another.'
    case 'passkeyNotSaved':
      return "Couldn't save the passkey. Check your connection and try again."
    case 'accountDisabled':
      return error.message
    case 'rateLimited':
      return error.retryAfter
        ? `Too many attempts. Try again in ${error.retryAfter} seconds.`
        : 'Too many attempts. Try again in a minute.'
    case 'unreachable':
      return UNREACHABLE_NOTICE
    case 'keysUnreadable':
      return "Signed in, but your encryption keys couldn't be opened. Contact support."
    case 'invalidSecretKey':
      return 'Secret Key is invalid. It starts with UANGKU- or ORATA-, then XXXXXX-XXXXXX-XXXXX-XXXXX-XXXXX'
    case 'savedSecretKeyLost':
      return "The Secret Key saved on this device can't be read anymore. Enter it again."
    case 'unsupportedBrowser':
      return "This browser can't unlock your data. Open Orata over HTTPS in an up-to-date browser."
    case 'invalidPhoto':
      return "That photo couldn't be used. Try another one."
    case 'unexpected':
      return 'Something went wrong. Try again.'
  }
}
