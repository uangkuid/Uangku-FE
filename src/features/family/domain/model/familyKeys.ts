/** Where an opened family key stands on this device. */
export interface FamilyKeyState {
  familyId: string
  /** The family key version now open; family data is sealed with it and sends it as `key_version`. */
  keyVersion: number
  /**
   * True when a rotation that removed someone is not finished on this device: call
   * `rotateFamilyKey` again (it rotates once more without them).
   */
  rotationRequired: boolean
}

/** Another member's safety number, to compare in person before trusting their keys. */
export interface MemberSafetyNumber {
  userId: string
  /** 12 groups of 5 digits, to read out or compare on screen. */
  safetyNumber: string
  /** The same fingerprint as a QR payload, for the other device to scan. */
  qrPayload: string
  status: 'unverified' | 'verified' | 'changed'
}

/** One family record whose writer could not be verified: the rotation stopped on it. */
export interface UnverifiedRecord {
  table: string
  recordId: string
  field: string
  /** The user id that signed it (`kid`). */
  writerId: string
}

/** How far a rotation got, for a progress bar. */
export interface RotationProgress {
  /** Records re-sealed and uploaded so far. */
  done: number
  /** Every record of the family's live data. */
  total: number
}

/** The outcome of a rotation. */
export interface RotationResult {
  /** The key version now current. */
  keyVersion: number
  /**
   * True when a saved candidate still held a wrap for someone who is no longer kept: it was
   * committed without them, then rotated again (`docs/encryption.md` §9, revoke first, then rotate).
   */
  rotatedAgain: boolean
}

/** Why a family key could not be opened or rotated. */
export type FamilyKeyFailure =
  /** No admin has wrapped the family key for this member yet: wait and poll `my-key`. */
  | { reason: 'pending' }
  /** The server served an older key version than this device accepted before. */
  | { reason: 'rolledBack'; served: number; accepted: number }
  /** The wrap was signed by someone whose keys are not verified here: compare their safety number. */
  | { reason: 'untrustedGranter'; userId: string }
  /** A member's keys are not verified (or changed): compare their safety number, then try again. */
  | { reason: 'untrustedMember'; userId: string }
  /**
   * A rotation is running; writes are locked until `expiresAt`. Started by another admin, or by this
   * user on another device or in a tab that lost its candidate: only `abortRotation` (asked of the
   * user, since it cancels that run) lets a new one start.
   */
  | { reason: 'rotationInProgress'; startedBy: string | null; expiresAt: string | null }
  /**
   * The browser would not store what keeps the family safe on this device (the accepted key version
   * or an owed rotation), e.g. site data blocked: the version is not accepted rather than unchecked.
   */
  | { reason: 'storageUnavailable' }
  /** The rotation was aborted: a record's writer could not be verified, re-seal it first (§7.3). */
  | { reason: 'unverifiedRecord'; record: UnverifiedRecord }
  /** The rotation is gone: a revoke or leave cancelled it, it expired, or another tab committed it. */
  | { reason: 'rotationCancelled' }
  /** The family key or the signed-in keys changed while this was running. */
  | { reason: 'keysChanged' }

export class FamilyKeyError extends Error {
  constructor(readonly failure: FamilyKeyFailure) {
    super(failure.reason)
    this.name = 'FamilyKeyError'
  }
}
