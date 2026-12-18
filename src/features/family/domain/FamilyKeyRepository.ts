import type {
  CreatedFamily,
  FamilyKeyState,
  MemberSafetyNumber,
  OwnSafetyNumber,
  RotationOptions,
  RotationResult,
} from './model/familyKeys'

/**
 * The family's keys on this device (backend `docs/encryption.md` §9, core lib
 * `docs/core_crypto.md`). Every method rejects with `FamilyKeyError` for the failures the user can
 * act on, and with `ApiError` for the rest.
 */
export interface FamilyKeyRepository {
  /**
   * A new family: the key pair and the Family Secret Key are made on the device (a few seconds for
   * RSA-4096), the name sealed to the key, and the private key wrapped for the creator and under the
   * Secret Key.
   */
  createFamily(name: string): Promise<CreatedFamily>

  /**
   * Opens this member's wrap of the family key (`my-key`) and keeps it for sealing and opening family
   * data. An older version than one accepted before is refused (anti-rollback).
   */
  openFamilyKey(familyId: string): Promise<FamilyKeyState>

  /**
   * A pending member opens the family key with the Family Secret Key and stores their own wrap, so
   * other devices open it with `openFamilyKey`. `familyKeyFingerprint` is the scanned invitation's;
   * null only for a join by typed code.
   */
  openFamilyKeyWithSecret(
    familyId: string,
    secretKey: string,
    familyKeyFingerprint: string | null,
  ): Promise<FamilyKeyState>

  /** Opens the family key, then rejects with `wrongSecretKey` unless `secretKey` opens it too. */
  checkSecretKey(familyId: string, secretKey: string): Promise<void>

  /**
   * Replaces the Family Secret Key (or sets the first one) without rotating, and returns the new one
   * for the Family Kit. For one that was lost or shown to an outsider; to keep out a former member,
   * rotate instead: they may still hold the family key.
   */
  changeSecretKey(familyId: string): Promise<string>

  /** Reads `userId`'s keys from the server, pins them and returns their safety number. */
  memberSafetyNumber(userId: string): Promise<MemberSafetyNumber>

  /**
   * The user's own safety number, from the public keys of the unlocked session (which login proved
   * match the private keys), never from a server answer. It needs no family key, so a member who
   * waits for the key can show it.
   */
  ownSafetyNumber(): Promise<OwnSafetyNumber>

  /**
   * Records that the user compared `safetyNumber` with that member in person. False when it is not
   * the safety number of the keys pinned now (read it again).
   */
  confirmSafetyNumber(userId: string, safetyNumber: string): boolean

  /** Wraps the family key for every pending member whose keys are verified; returns those granted. */
  grantPendingMembers(familyId: string): Promise<string[]>

  /**
   * Rotates the family key and re-seals every live family record to it (§9.1), keeping it for
   * `memberIds` (the other members, without this user). Family writes are locked (423) meanwhile.
   * To remove someone: revoke them first, then rotate without them. The Family Secret Key is then
   * replaced too, and the new one returned.
   */
  rotateFamilyKey(
    familyId: string,
    memberIds: string[],
    options?: RotationOptions,
  ): Promise<RotationResult>

  /**
   * Drops the rotation in progress and releases the write lock. Nothing changes if there is none.
   * Only on the user's explicit confirmation: it cancels whichever rotation is running, another
   * device's included.
   */
  abortRotation(familyId: string): Promise<void>
}
