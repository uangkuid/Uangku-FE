import type {
  FamilyKeyState,
  MemberSafetyNumber,
  RotationProgress,
  RotationResult,
} from './model/familyKeys'

/**
 * The family's keys on this device (backend `docs/encryption.md` §9, core lib
 * `docs/core_crypto.md`). Every method rejects with `FamilyKeyError` for the failures the user can
 * act on, and with `ApiError` for the rest.
 */
export interface FamilyKeyRepository {
  /**
   * A new family: the key pair is made on the device (a few seconds for RSA-4096), the name sealed
   * to it, and the private key wrapped for the creator. Returns the family's id, made here.
   */
  createFamily(name: string): Promise<string>

  /**
   * Opens this member's wrap of the family key (`my-key`) and keeps it for sealing and opening family
   * data. An older version than one accepted before is refused (anti-rollback).
   */
  openFamilyKey(familyId: string): Promise<FamilyKeyState>

  /** Reads `userId`'s keys from the server, pins them and returns their safety number. */
  memberSafetyNumber(userId: string): Promise<MemberSafetyNumber>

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
   * To remove someone: revoke them first, then rotate without them.
   */
  rotateFamilyKey(
    familyId: string,
    memberIds: string[],
    onProgress?: (progress: RotationProgress) => void,
  ): Promise<RotationResult>

  /** Drops the rotation in progress and releases the write lock. Nothing changes if there is none. */
  abortRotation(familyId: string): Promise<void>
}
