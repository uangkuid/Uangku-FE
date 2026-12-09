/**
 * The family endpoints' shapes (`docs/api-contract.md` §4.12, backend `docs/encryption.md` §9).
 * Every `name` and `wrapped_private_key` is an envelope v3 signed by the caller.
 */

/**
 * `POST /family`. `id` is made on the device: it is part of the envelopes' context. `name` is sealed
 * to the family key for `(families, id, name, id, 1)`, `wrapped_private_key` to the creator's own
 * public key for `(family_member_keys, userId, wrapped_private_key, id, 1)`.
 */
export interface CreateFamilyRequest {
  id: string
  name: string
  public_key: string
  wrapped_private_key: string
}

/**
 * `GET /family/{id}/my-key`. `wrapped_private_key` is null while `key_status` is `pending`: an admin
 * has not wrapped the family key for this member yet.
 */
export interface MyFamilyKeyDto {
  public_key: string
  key_version: number
  wrapped_private_key: string | null
  key_status: 'pending' | 'granted'
}

/** An item of `GET /family/{id}/pending-keys` (not paginated): active members without a wrap. */
export interface PendingMemberKeyDto {
  user_id: string
  /** Null for a user without keys, who cannot be given the family key. */
  public_key: string | null
  sign_public_key: string | null
}

/** `GET /user/{id}/keys`: the keys of oneself, or of a user who shares a family or wallet. */
export interface UserKeysDto {
  id: string
  public_key: string
  sign_public_key: string
}

/** A wrap of the family key for one member, sealed to `recipient_public_key`. */
export interface MemberKeyDto {
  user_id: string
  wrapped_private_key: string
  /** The member's public key the wrap was sealed to: 409 with `data.user_id` once they replaced it. */
  recipient_public_key: string
}

/** `POST /family/{id}/member-key`: `key_version` must be the stored one (409 otherwise). */
export interface GrantMemberKeyRequest extends MemberKeyDto {
  key_version: number
}

/** `POST /family/{id}/rotation`: `{ id, key_version, expires_at }`. */
export interface RotationDto {
  id: string
  key_version: number
  expires_at: string
}

/**
 * The 409 of `POST /family/{id}/rotation`: another rotation is running (`started_by`, `expires_at`),
 * or `key_version` is not the stored one + 1 (`key_version`, the stored one).
 */
export interface RotationConflictDto {
  started_by?: string
  expires_at?: string
  key_version?: number
}

export type RotationTable = 'families' | 'wallets' | 'transactions' | 'wallet_snapshots'

/**
 * One envelope of the family's live data, from `GET /family/{id}/rotation/records`. Its context is
 * `(table, record_id, field, scope, revision)`; a snapshot's `record_id` and `scope` are its wallet.
 */
export interface RotationRecordDto {
  table: RotationTable
  record_id: string
  field: string
  scope: string
  revision: number
  envelope: string
}

/** One page of the manifest: `data` holds `{ data, meta }` (not the envelope's own `meta`). */
export interface RotationRecordPageDto {
  data: RotationRecordDto[]
  meta: { current_page: number; last_page: number; per_page: number; total: number }
}

/** A re-sealed envelope for `revision` (the stored one + 1), for `POST …/rotation/records`. */
export interface StagedRecordDto {
  table: RotationTable
  record_id: string
  field: string
  revision: number
  envelope: string
}

/** `POST /family/{id}/rotation/commit`: the candidate key and a wrap for every member who keeps it. */
export interface CommitRotationRequest {
  public_key: string
  key_version: number
  member_keys: MemberKeyDto[]
}

/** The 409s of the commit: records still missing, a stale version, or a member's replaced key. */
export interface CommitConflictDto {
  missing?: number
  key_version?: number
  user_id?: string
}
