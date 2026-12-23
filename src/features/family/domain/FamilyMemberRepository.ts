import type { FamilyDetails, FamilyMember, OwnNameState } from './model/familyMembers'

/**
 * The family and its members, with the names sealed to the family key (backend `docs/encryption.md`
 * §9.4). Every method opens the family key first and rejects with `FamilyKeyError` when it cannot.
 */
export interface FamilyMemberRepository {
  getFamily(familyId: string): Promise<FamilyDetails>

  /** Every active member, oldest first. A name that does not open does not fail the list. */
  getMembers(familyId: string): Promise<FamilyMember[]>

  /** Seals a new family name. Admins only. */
  renameFamily(familyId: string, name: string): Promise<void>

  /**
   * Ends the user's membership and forgets the family key here. Refused (`ApiError` 409) for the
   * last admin while others are still members.
   */
  leaveFamily(familyId: string): Promise<void>

  /**
   * Takes a member out of the family and its wallets. Admins only. They may still hold the family
   * key: rotate it right after.
   */
  removeMember(familyId: string, userId: string): Promise<void>

  /** Makes a member an admin, or an admin a member again. Admins only. */
  setAdmin(familyId: string, userId: string, admin: boolean): Promise<void>

  /** Seals this user's own name for the family. */
  setDisplayName(familyId: string, name: string): Promise<void>

  /**
   * Signs this user's own name again after an admin's rotation re-signed it, so it outlives that
   * admin's role. A name whose signer is no longer an admin is never signed again by itself.
   */
  refreshOwnName(familyId: string): Promise<OwnNameState>
}
