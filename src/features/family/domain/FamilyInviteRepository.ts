import type {
  FamilyInvitation,
  InvitePreview,
  JoinedFamily,
  NewInvite,
} from './model/familyInvites'

/**
 * Time-based family invitations (backend `docs/encryption.md` §9.3). Methods reject with
 * `FamilyInviteError` or `FamilyKeyError` for what the user can act on, and with `ApiError` otherwise.
 */
export interface FamilyInviteRepository {
  /** Opens an invitation (admins). A new one replaces the family's previous one. */
  createInvite(familyId: string, invite: NewInvite): Promise<FamilyInvitation>

  /** Reads a scanned QR and opens its preview, without joining. */
  readInvite(qrFrame: string): Promise<InvitePreview>

  /**
   * Joins with a scanned QR, then opens the family key with the Secret Key it carries. The code in a
   * QR is good for about 30 to 60 seconds: scan again when the user took longer to confirm.
   */
  joinWithQr(qrFrame: string): Promise<JoinedFamily>

  /** Joins with the 8 characters as typed. The Family Secret Key is then asked for separately. */
  joinWithCode(code: string): Promise<JoinedFamily>
}
