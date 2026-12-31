import type { AuthError } from '../domain/model/AuthError'
import { PASSKEY_NAME_MAX_LENGTH, type Passkey } from '../domain/model/Passkey'
import { authErrorMessage } from './authErrorCopy'
import { agoOf, dayOf } from './deviceCopy'

export const CODE_NOT_SENT = "We couldn't send the code. Check your connection and try again."

/** The line under a passkey's name. */
export function passkeyActivity({ addedAt, lastUsedAt }: Passkey, now: number): string {
  const used = lastUsedAt === null ? 'Not used yet' : `Used ${agoOf(lastUsedAt, now)}`
  return addedAt === null ? used : `Added ${dayOf(addedAt)} · ${used}`
}

/** What is wrong with a typed name, or an empty text. */
export function passkeyNameError(name: string): string {
  const wanted = name.trim()
  if (!wanted) return 'Enter a name for this passkey.'
  if (wanted.length <= PASSKEY_NAME_MAX_LENGTH) return ''
  return `Use ${PASSKEY_NAME_MAX_LENGTH} characters or fewer.`
}

/** The message of a failure in My Account, where the user is signed in already. */
export function managePasskeyMessage(error: AuthError): string {
  switch (error.kind) {
    case 'passkeyUnknown':
      return 'This passkey is no longer on your account.'
    case 'passkeyUnavailable':
      return "Passkeys aren't available right now. Try again later."
    default:
      return authErrorMessage(error)
  }
}

/** The same on the screen that offers one, whose title says it. */
export function offeredPasskeyFailure(error: AuthError): { title: string; text: string } {
  const { message, hint } = addPasskeyFailure(error)
  const text = `${message} ${hint}`
  switch (error.kind) {
    case 'passkeyFailed':
      return {
        title: "The passkey wasn't added",
        text: 'Nothing changed on your account. Try again, or add one later from Passkeys in My Account.',
      }
    case 'passkeyCannotUnlock':
      return { title: "This passkey can't open your data", text: `So we didn't add it. ${hint}` }
    case 'passkeyExists':
      return { title: 'You already have a passkey here', text }
    case 'passkeyNotSaved':
      if (error.unsure) return { title: "We're not sure your passkey was added", text }
      return { title: "The passkey wasn't added", text }
    default:
      return { title: "The passkey wasn't added", text }
  }
}

/** Why no passkey was added, and what that leaves the user with. */
export function addPasskeyFailure(error: AuthError): { message: string; hint: string } {
  const NOTHING = 'Nothing changed on your account.'
  switch (error.kind) {
    case 'passkeyFailed':
      return {
        message: "The passkey wasn't added. The prompt was closed or took too long.",
        hint: NOTHING,
      }
    case 'passkeyExists':
      return {
        message: authErrorMessage(error),
        hint: "You don't need another one here. To add a passkey elsewhere, try from that device.",
      }
    case 'passkeyCannotUnlock':
      return {
        message: "This passkey can't open your data, so we didn't add it.",
        hint: 'Try another device or password manager. Your device may still list this passkey, and you can delete it there.',
      }
    case 'passkeyNotSaved':
      return {
        message: authErrorMessage(error),
        hint: error.unsure
          ? 'It may have been saved all the same. Check your passkeys before you add another.'
          : `${NOTHING} Your device may already list this passkey, and you can delete it there.`,
      }
    default:
      return { message: managePasskeyMessage(error), hint: NOTHING }
  }
}
