import type { FamilyRole } from '@/core/model'

/**
 * A sealed name as this device reads it:
 * - `shown`: opened, and signed by someone this device trusts;
 * - `none`: there is none, or someone signed it who may not;
 * - `unverified`: its writer's keys are not verified here, or it does not open: compare the safety
 *   number of `writerId` first.
 */
export type SealedName =
  | { state: 'shown'; text: string }
  | { state: 'none' }
  | { state: 'unverified'; writerId: string | null }

export interface FamilyDetails {
  id: string
  name: SealedName
  memberCount: number
  hasSecretKey: boolean
  /** Someone who could open the family key left since the last rotation (`rotateFamilyKey`). */
  rotationRequired: boolean
}

export interface FamilyMember {
  userId: string
  name: SealedName
  /** A temporary URL. */
  avatar: string | null
  role: FamilyRole
  /** Whether they hold the family key; a `pending` member opens it themself or waits for an admin. */
  keyStatus: 'pending' | 'granted'
  /** ISO 8601. */
  joinedAt: string
}

/**
 * What `refreshOwnName` found. `nameNeeded`: the user has no name others will accept (never set, or
 * last signed by someone who is no longer an admin): ask them to type it.
 */
export type OwnNameState = 'current' | 'resealed' | 'nameNeeded'
