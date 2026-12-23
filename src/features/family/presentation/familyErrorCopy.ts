import { ApiError } from '@/core/network/ApiError'
import { FamilyInviteError } from '../domain/model/familyInvites'
import { FamilyKeyError, type FamilyKeyFailure } from '../domain/model/familyKeys'

/** `14:05`, in the user's time zone; the server sends UTC. */
function clock(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function rotationCopy(expiresAt: string | null): string {
  const time = clock(expiresAt)
  return time
    ? `The family is being rotated to a new key. Try again after ${time}.`
    : 'The family is being rotated to a new key. Try again in a few minutes.'
}

function keyCopy(failure: FamilyKeyFailure): string {
  switch (failure.reason) {
    case 'pending':
      return 'You don’t have the family key on this device yet. Enter the Family Secret Key, or wait for an admin to give you the key.'
    case 'rolledBack':
    case 'secretRolledBack':
      return 'The server showed an older version of this family’s keys than this device has seen. Don’t continue: someone may be tampering with the connection.'
    case 'untrustedGranter':
      return 'The admin who gave you the key isn’t verified on this device. Compare their safety number with them first.'
    case 'untrustedMember':
      return 'A member’s keys aren’t verified on this device. Compare their safety number with them, then try again.'
    case 'rotationInProgress':
      return rotationCopy(failure.expiresAt)
    case 'storageUnavailable':
      return 'Your browser won’t store what keeps the family safe on this device. Allow site data for Uangku, then try again.'
    case 'unverifiedRecord':
      return 'The rotation stopped because a family record couldn’t be verified. Family changes stay locked until it expires or you cancel it.'
    case 'rotationCancelled':
      return 'The rotation was cancelled. Try again.'
    case 'wrongSecretKey':
      return 'That isn’t this family’s Secret Key. Check it and try again.'
    case 'noSecretKey':
      return 'This family has no Secret Key. Ask an admin to give you the key.'
    case 'familyKeyMismatch':
      return 'The family key changed since this invitation was made. Ask for a new invitation, or wait for an admin to give you the key.'
    case 'keysChanged':
      return 'Your keys changed while this was running. Try again.'
  }
}

function inviteCopy(error: FamilyInviteError): string {
  switch (error.reason) {
    case 'notAnInvite':
      return 'That isn’t a Uangku family invitation.'
    case 'codeInvalid':
      return 'That code isn’t right, or it has run out. Use the current one.'
    case 'gone':
      return 'This invitation has ended. Ask the admin for a new one.'
    case 'alreadyInFamily':
      return 'You’re already in a family.'
  }
}

/**
 * What the user reads when a family step fails: our own words, never the server's message.
 * `whatFailed` finishes “Couldn’t …” for a failure that has no copy of its own (“load the family”).
 */
export function familyErrorCopy(error: unknown, whatFailed: string): string {
  if (error instanceof FamilyKeyError) return keyCopy(error.failure)
  if (error instanceof FamilyInviteError) return inviteCopy(error)
  if (error instanceof ApiError) {
    if (error.isNetworkError) return `Couldn’t ${whatFailed}. Check your connection and try again.`
    if (error.status === 423) {
      const expiresAt = (error.data as { expires_at?: string } | null)?.expires_at ?? null
      return rotationCopy(expiresAt)
    }
    if ((error.data as { reason?: string } | null)?.reason === 'last_admin') {
      return 'You’re the only admin. Make another member an admin before you leave.'
    }
    if (error.status === 403) return `You can’t ${whatFailed}.`
    if (error.status === 429) return 'Too many tries. Wait a moment, then try again.'
  }
  return `Couldn’t ${whatFailed}. Try again.`
}
