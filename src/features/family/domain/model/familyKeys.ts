/** Where an opened family key stands on this device. */
export interface FamilyKeyState {
  familyId: string
  /** The family key version now open; family data is sealed with it and sends it as `key_version`. */
  keyVersion: number
  /**
   * True when someone who could open the family key left and no rotation settled it, or when a rotation
   * that removed someone is not finished on this device: an admin calls `rotateFamilyKey`. It is
   * optional: the server already keeps them out (backend `docs/encryption.md` §9.2).
   */
  rotationRequired: boolean
  /** Whether the family has a Family Secret Key, with which a member opens the key themself. */
  hasSecretKey: boolean
  /** Which Family Secret Key is current: 1, 2, … and 0 without one. */
  secretGeneration: number
}

/** A family that was just created. */
export interface CreatedFamily {
  familyId: string
  /**
   * The Family Secret Key, made on this device: show it once, in the Family Kit. It cannot be read
   * back from the server; when it is lost, an admin replaces it (`changeSecretKey`).
   */
  secretKey: string
}

export interface RotationOptions {
  /**
   * Also replace the Family Secret Key. It is replaced anyway when someone who knows it left
   * (`rotationRequired`), or a rotation would not keep them out.
   */
  changeSecretKey?: boolean
  onProgress?: (progress: RotationProgress) => void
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

/** The signed-in user's own safety number, for others to compare against. */
export interface OwnSafetyNumber {
  /** 12 groups of 5 digits, like `MemberSafetyNumber.safetyNumber`. */
  safetyNumber: string
  /** The same fingerprint as a QR payload. */
  qrPayload: string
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
   * True when a candidate saved earlier could already be opened by someone who must not keep the key
   * (their wrap, or the former Family Secret Key): it was committed, then rotated again
   * (`docs/encryption.md` §9, revoke first, then rotate).
   */
  rotatedAgain: boolean
  /**
   * The new Family Secret Key when the rotation replaced it: show it in the Family Kit, the former one
   * opens nothing any more. Null when it did not change.
   */
  newSecretKey: string | null
}

/** Why a family key could not be opened or rotated. */
export type FamilyKeyFailure =
  /** No admin has wrapped the family key for this member yet: wait and poll `my-key`. */
  | { reason: 'pending' }
  /** The server served an older key version than this device accepted before. */
  | { reason: 'rolledBack'; served: number; accepted: number }
  /**
   * The wrap (or the sealed Family Secret Key) was signed by someone whose keys are not verified here:
   * compare their safety number. A rotation that replaces the Secret Key does not need the latter.
   */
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
   * or Secret Key generation, or an owed rotation), e.g. site data blocked: it is not accepted rather
   * than unchecked. `newSecretKey` is set when the server had already taken a new Family Secret Key:
   * show it in the Family Kit all the same, this is its only copy.
   */
  | { reason: 'storageUnavailable'; newSecretKey?: string }
  /**
   * The rotation stopped: a record's writer could not be verified. Verify them and rotate again, which
   * goes on with the same rotation. Until then family writes stay locked: it expires after 15 minutes
   * without activity, or the user cancels it (`abortRotation`). It is never cancelled by itself.
   */
  | { reason: 'unverifiedRecord'; record: UnverifiedRecord }
  /** The rotation is gone: a revoke or leave cancelled it, it expired, or another tab committed it. */
  | { reason: 'rotationCancelled' }
  /** This is not the family's current Secret Key (mistyped, or replaced since). */
  | { reason: 'wrongSecretKey' }
  /** The family has no Family Secret Key: an admin grants the key. */
  | { reason: 'noSecretKey' }
  /**
   * The server's family key is not the one the invitation named: the family rotated since, or the key
   * is not the family's. Nothing was opened. Scan a fresh QR and try again with its fingerprint, or
   * wait for an admin to grant the key. Do not join again.
   */
  | { reason: 'familyKeyMismatch' }
  /** The server served an older Family Secret Key than this device saw before. */
  | { reason: 'secretRolledBack'; served: number; accepted: number }
  /** The family key or the signed-in keys changed while this was running. */
  | { reason: 'keysChanged' }

export class FamilyKeyError extends Error {
  constructor(readonly failure: FamilyKeyFailure) {
    super(failure.reason)
    this.name = 'FamilyKeyError'
  }
}
