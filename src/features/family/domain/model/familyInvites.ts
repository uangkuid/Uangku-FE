import type { FamilyRole } from '@/core/model'
import type { FamilyKeyFailure } from './familyKeys'

/** What an invitation shows right now; both change every 30 seconds. */
export interface InviteCode {
  /** The 8 characters to read out or type. */
  code: string
  /** The text of the QR. It carries the sealed Family Secret Key: show it, never store or send it. */
  qrFrame: string
  /** When to ask for the next one (epoch milliseconds). */
  validUntil: number
}

/** An open invitation on the inviter's device. It admits one person and lasts 5 minutes. */
export interface FamilyInvitation {
  id: string
  familyId: string
  /** Epoch milliseconds. */
  expiresAt: number
  /** The code and QR for `now` (epoch milliseconds, the current time by default). */
  current(now?: number): Promise<InviteCode>
  /** Wipes the invitation's keys from this device: call it when the sheet closes. */
  close(): void
}

/** What goes into a new invitation. */
export interface NewInvite {
  /** Both names are sealed into the preview the invited person sees; the server cannot read them. */
  familyName: string
  inviterName: string
  /**
   * The Family Secret Key to carry in the QR, so the invited person opens the family at once. Null
   * leaves it out: they type it, or wait for an admin (`grantPendingMembers`).
   */
  secretKey: string | null
}

/** A scanned invitation, before joining. */
export interface InvitePreview {
  invitationId: string
  familyName: string
  inviterName: string
  memberCount: number
  /** ISO 8601. */
  expiresAt: string
  hasSecretKey: boolean
  /** Pass it to `openFamilyKeyWithSecret` when retrying with a fresh QR after a rotation. */
  familyKeyFingerprint: string | null
}

/**
 * The outcome of a join that the server accepted. Opening the family key is a step of its own: when
 * `keyOpened` is false the user is a member all the same, so never join again.
 */
export interface JoinedFamily {
  familyId: string
  role: FamilyRole
  keyOpened: boolean
  /**
   * Why the key is not open, when it is something the user can act on. `pending` with
   * `hasSecretKey`: ask for the Family Secret Key (`openFamilyKeyWithSecret`); without it: an admin
   * grants the key. Null when it opened, or when the reason is technical (offline, say): try again.
   */
  failure: FamilyKeyFailure | null
  hasSecretKey: boolean
  /** The Family Secret Key from the QR, for the Family Kit and for a retry. Memory only. */
  secretKey: string | null
  familyKeyFingerprint: string | null
}

export type FamilyInviteFailure =
  /** What was scanned is not an invitation of this version, or is damaged. */
  | 'notAnInvite'
  /** A wrong or outdated code: scan or type the current one. The fifth wrong one ends the invitation. */
  | 'codeInvalid'
  /** Expired, used, replaced by a newer one, or ended by wrong codes: ask for a new one. */
  | 'gone'
  /** The user is an active member of a family already. */
  | 'alreadyInFamily'

export class FamilyInviteError extends Error {
  constructor(readonly reason: FamilyInviteFailure) {
    super(reason)
    this.name = 'FamilyInviteError'
  }
}
