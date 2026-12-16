import { ApiError } from '@/core/network/ApiError'
import { FamilyInviteError } from '../../domain/model/familyInvites'
import { FamilyKeyError } from '../../domain/model/familyKeys'

/**
 * A family write refused because a rotation is running (423 with `data.expires_at`) as the failure the
 * screens know; any other error unchanged.
 */
export function toLockedFailure(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.status !== 423) return error
  const expiresAt = (error.data as { expires_at?: string } | null)?.expires_at ?? null
  return new FamilyKeyError({ reason: 'rotationInProgress', startedBy: null, expiresAt })
}

/** The join refusals. The backend has no error codes here, so the message is all that tells them apart. */
const GONE = [
  'Family invitation not found',
  'Family invitation not valid',
  'Too many invalid join codes, ask for a new invitation',
]
const CODE_INVALID = ['Join code not valid', 'A join code is required for this invitation']
const ALREADY_IN_FAMILY = ['You already join this family', 'You only can join one family']

export function toJoinFailure(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.status !== 400) return toLockedFailure(error)
  if (GONE.includes(error.message)) return new FamilyInviteError('gone')
  if (CODE_INVALID.includes(error.message)) return new FamilyInviteError('codeInvalid')
  if (ALREADY_IN_FAMILY.includes(error.message)) return new FamilyInviteError('alreadyInFamily')
  return error
}
