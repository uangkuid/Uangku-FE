import type { FamilyRole } from '@/core/model'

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
  /** The Family Secret Key's wrap, for generation 1 (backend `docs/encryption.md` §9.2). */
  secret_wrapped_private_key: string
  secret_kek: string
}

/**
 * The family private key sealed under the Family Secret Key, and that key's KEK sealed to the family
 * key, both for `secret_generation` (backend `docs/encryption.md` §9.2).
 */
export interface SecretWrapBody {
  secret_wrapped_private_key: string
  secret_kek: string
  secret_generation: number
}

/** `GET /family/{id}/secret-wrap` (5 a minute, 30 an hour). 404 for a family without a Secret Key. */
export interface SecretWrapDto {
  public_key: string
  key_version: number
  secret_generation: number
  secret_wrapped_private_key: string
  /** Only for admins. */
  secret_kek?: string
}

/** `PUT /family/{id}/secret`: `secret_generation` is the stored one + 1 (409 otherwise). */
export interface ChangeSecretRequest extends SecretWrapBody {
  key_version: number
}

/** `POST /family/{id}/my-key`: one's own wrap, made after opening the key with the Secret Key. */
export interface SelfGrantRequest {
  wrapped_private_key: string
  recipient_public_key: string
  key_version: number
}

/** `GET /family/{id}`. `member` lists the first five only: read `GET …/member` for everyone. */
export interface FamilyDto {
  id: string
  name: string
  revision: number
  public_key: string
  key_version: number
  rotation_required_at: string | null
  has_secret_key: boolean
  secret_generation: number
  member_count: number
}

/** An item of `GET /family/{id}/member` and `…/admin` (paginated, active members only). */
export interface FamilyMemberDto {
  /** The user's id. */
  id: string
  avatar: string | null
  role: FamilyRole
  key_status: 'pending' | 'granted'
  /** Sealed to the family key for `(family_members, id, display_name, family, revision)`; null without one. */
  display_name: string | null
  display_name_revision: number
  created_at: string
}

/** `PUT /family/{id}` (admins): `revision` is the stored one + 1 (409 with `data.revision`). */
export interface RenameFamilyRequest {
  name: string
  revision: number
  key_version: number
}

/** `PUT /family/{id}/profile`: `revision` is the stored one + 1 (409 with `data.revision`). */
export interface UpdateProfileRequest {
  display_name: string
  revision: number
  key_version: number
}

/** `POST /family/{id}/invite` for a time-based invitation (backend `docs/encryption.md` §9.3). */
export interface InviteRequest {
  id: string
  totp_seed: string
  unseal_key: string
  sealed_preview: string
}

export interface InviteDto {
  id: string
  family: string
  expired_at_timestamp: number
}

/** `GET /family/invite/{id}/preview`. */
export interface InvitePreviewDto {
  id: string
  family: string
  sealed_preview: string
  member_count: number
  expires_at: string
}

/** `POST /family/join`: the id from a QR with its code, or a typed code alone. */
export interface JoinFamilyRequest {
  invitation_id?: string
  code: string
}

export interface JoinedFamilyDto {
  id: string
  family: string
  role: FamilyRole
  public_key: string
  key_version: number
  key_status: 'pending' | 'granted'
  has_secret_key: boolean
  /** Opens the Secret Key sealed in the QR; given to the one person who joins. */
  unseal_key?: string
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
  /** When someone who could open the key left; null once a rotation settled it. */
  rotation_required_at: string | null
  has_secret_key: boolean
  /** 0 for a family without a Family Secret Key. */
  secret_generation: number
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

export type RotationTable =
  'families' | 'family_members' | 'wallets' | 'transactions' | 'wallet_snapshots'

/**
 * One envelope of the family's live data, from `GET /family/{id}/rotation/records`. Its context is
 * `(table, record_id, field, scope, revision)`; a snapshot's `record_id` and `scope` are its wallet, a
 * member name's are the member and the family.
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

/**
 * `POST /family/{id}/rotation/commit`: the candidate key and a wrap for every member who keeps it. A
 * family with a Secret Key also sends its wrap of the new key.
 */
export interface CommitRotationRequest extends Partial<SecretWrapBody> {
  /** The id the start returned. */
  rotation_id: string
  public_key: string
  key_version: number
  member_keys: MemberKeyDto[]
  /** The wrap is under a new Family Secret Key, for the stored generation + 1. */
  secret_change?: true
}

/**
 * The 409s of the key endpoints: records still missing, a stale version, a member's replaced key, or
 * a `reason`. `rotation_replaced` answers a batch or a commit: the rotation named is not the running
 * one. `already_granted` answers a member who already holds a wrap of the family key.
 */
export interface ConflictDto {
  reason?:
    | 'rotation_replaced'
    | 'secret_wrap_required'
    | 'secret_generation_changed'
    | 'no_secret_key'
    | 'already_granted'
  missing?: number
  key_version?: number
  user_id?: string
}
