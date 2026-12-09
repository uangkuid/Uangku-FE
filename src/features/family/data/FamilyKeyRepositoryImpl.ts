import {
  EnvelopeContextInput,
  FamilyMemberInput,
  UangkuCryptoError,
  type FamilyKey,
  type UnlockedSession,
} from '@uangku/core-crypto'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { keyPins, type KeyPinStore } from '@/core/crypto/keyPins'
import { keyring } from '@/core/crypto/keyring'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import type { FamilyKeyRepository } from '../domain/FamilyKeyRepository'
import {
  FamilyKeyError,
  type FamilyKeyState,
  type MemberSafetyNumber,
  type RotationProgress,
  type RotationResult,
} from '../domain/model/familyKeys'
import { LocalFamilyKeyWatermark, type FamilyKeyWatermark } from './local/FamilyKeyWatermark'
import {
  LocalFollowUpRotationStore,
  type FollowUpRotationStore,
} from './local/FollowUpRotationStore'
import {
  IndexedDbRotationCandidateStore,
  type RotationCandidate,
  type RotationCandidateStore,
} from './local/RotationCandidateStore'
import type {
  CommitConflictDto,
  MemberKeyDto,
  RotationConflictDto,
  RotationRecordDto,
  StagedRecordDto,
} from './remote/dto'
import { familyApi } from './remote/familyApi'

/** The keys of the signed-in user and their id, the `kid` of everything they sign. */
interface Owner {
  session: UnlockedSession
  userId: string
}

/** How often a commit that found records missing (409 `missing`) re-reads the manifest. */
const COMMIT_ATTEMPTS = 3

export interface FamilyKeyRepositoryDeps {
  candidates: RotationCandidateStore
  watermark: FamilyKeyWatermark
  pins: KeyPinStore
  followUps: FollowUpRotationStore
}

/**
 * The family key lifecycle on the web (backend `docs/encryption.md` §9 and §9.1, core lib
 * `docs/core_crypto.md`). Opened keys live in `familyKeyring`; trust in other members comes from
 * `keyPins`, never from the response that carries their keys or their envelopes.
 */
export class FamilyKeyRepositoryImpl implements FamilyKeyRepository {
  private readonly candidates: RotationCandidateStore
  private readonly watermark: FamilyKeyWatermark
  private readonly pins: KeyPinStore
  private readonly followUps: FollowUpRotationStore

  constructor(deps: Partial<FamilyKeyRepositoryDeps> = {}) {
    this.candidates = deps.candidates ?? new IndexedDbRotationCandidateStore()
    this.watermark = deps.watermark ?? new LocalFamilyKeyWatermark()
    this.pins = deps.pins ?? keyPins
    this.followUps = deps.followUps ?? new LocalFollowUpRotationStore()
  }

  async createFamily(name: string): Promise<string> {
    const owner = currentOwner()
    const id = crypto.randomUUID()
    const library = uangkuCrypto()
    const created = await library.createFamilyKey(owner.session, owner.userId, id)
    try {
      const sealedName = await library.sealEnvelope(
        owner.session,
        owner.userId,
        created.publicKeyBase64,
        new EnvelopeContextInput('families', id, 'name', id, 1),
        name,
      )
      checkOwner(owner)
      await familyApi.create({
        id,
        name: sealedName,
        public_key: created.publicKeyBase64,
        wrapped_private_key: created.wrappedPrivateKey,
      })
    } catch (error) {
      created.familyKey.destroy()
      throw error
    }
    // The family exists now. A sign-out while it was being sent keeps the key out of the keyring the
    // next account gets; whoever signs in opens it from `my-key` instead, as they do when the version
    // cannot be recorded here.
    if (
      !isCurrentOwner(owner) ||
      !(await this.watermark.raise(owner.userId, id, created.keyVersion)) ||
      !isCurrentOwner(owner)
    ) {
      created.familyKey.destroy()
      return id
    }
    familyKeyring.set(created.familyKey)
    return id
  }

  async openFamilyKey(familyId: string): Promise<FamilyKeyState> {
    const owner = currentOwner()
    return this.openCurrent(owner, familyId)
  }

  async memberSafetyNumber(userId: string): Promise<MemberSafetyNumber> {
    const owner = currentOwner()
    const keys = await this.observeMember(owner, userId)
    return {
      userId,
      safetyNumber: keys.safetyNumber,
      qrPayload: keys.qrPayload,
      status: keys.status,
    }
  }

  confirmSafetyNumber(userId: string, safetyNumber: string): boolean {
    return this.pins.verify(currentOwner().userId, userId, safetyNumber)
  }

  async grantPendingMembers(familyId: string): Promise<string[]> {
    const owner = currentOwner()
    await this.openCurrent(owner, familyId)
    const key = requireKey(familyId)
    const pending = (await familyApi.pendingKeys(familyId)).data
    const granted: string[] = []
    for (const member of pending) {
      if (!member.public_key || !member.sign_public_key) continue
      const pin = await this.pinKeys(
        owner,
        member.user_id,
        member.public_key,
        member.sign_public_key,
      )
      // Only someone compared in person gets the key: the server may have swapped theirs.
      if (pin.status !== 'verified') continue
      const wrap = await uangkuCrypto().grantFamilyKey(
        owner.session,
        owner.userId,
        key,
        new FamilyMemberInput(
          member.user_id,
          member.public_key,
          member.sign_public_key,
          pin.safetyNumber,
        ),
      )
      checkOwner(owner)
      await familyApi.grantMemberKey(familyId, {
        user_id: wrap.userId,
        wrapped_private_key: wrap.wrappedPrivateKey,
        recipient_public_key: wrap.recipientPublicKeyBase64,
        key_version: key.keyVersion,
      })
      granted.push(member.user_id)
    }
    return granted
  }

  async rotateFamilyKey(
    familyId: string,
    memberIds: string[],
    onProgress?: (progress: RotationProgress) => void,
  ): Promise<RotationResult> {
    const owner = currentOwner()
    const kept = memberIds.filter((id) => id !== owner.userId)
    // Two tabs rotating the same family would each stage their own candidate's envelopes.
    return withRotationLock(familyId, async () => {
      const first = await this.rotateOnce(owner, familyId, kept, onProgress)
      if (!first.dropped) {
        // Any rotation with a fresh candidate is the follow-up an earlier run may still owe.
        await this.followUps.clear(owner.userId, familyId, first.committed)
        return { keyVersion: first.keyVersion, rotatedAgain: false }
      }
      // The saved candidate still held a wrap for someone who is gone: what was sealed under it may
      // be readable by them, so rotate once more with a fresh candidate (revoke first, then rotate).
      // That debt was saved before the commit, so a closed tab still reports it (`rotationRequired`).
      const second = await this.rotateOnce(owner, familyId, kept, onProgress)
      await this.followUps.clear(owner.userId, familyId, second.committed)
      return { keyVersion: second.keyVersion, rotatedAgain: true }
    })
  }

  async abortRotation(familyId: string): Promise<void> {
    await abortQuietly(familyId)
  }

  /** Opens `my-key` unless the same version is already open, and accepts it as current. */
  private async openCurrent(owner: Owner, familyId: string): Promise<FamilyKeyState> {
    const dto = (await familyApi.myKey(familyId)).data
    checkOwner(owner)
    if (dto.key_status === 'pending' || !dto.wrapped_private_key) {
      throw new FamilyKeyError({ reason: 'pending' })
    }
    const accepted = this.watermark.get(owner.userId, familyId)
    if (dto.key_version < accepted) {
      throw new FamilyKeyError({ reason: 'rolledBack', served: dto.key_version, accepted })
    }

    const open = familyKeyring.get(familyId)
    if (!open || open.keyVersion !== dto.key_version || open.publicKeyBase64 !== dto.public_key) {
      const key = await this.openWrap(
        owner,
        familyId,
        dto.key_version,
        dto.public_key,
        dto.wrapped_private_key,
      )
      try {
        await this.accept(owner, familyId, dto.key_version)
      } catch (error) {
        key.destroy()
        throw error
      }
      // Checked again with no await before the install: an older key never replaces a newer one.
      const accepted = this.watermark.get(owner.userId, familyId)
      if (dto.key_version < accepted || !isCurrentOwner(owner)) {
        key.destroy()
        throw new FamilyKeyError(
          isCurrentOwner(owner)
            ? { reason: 'rolledBack', served: dto.key_version, accepted }
            : { reason: 'keysChanged' },
        )
      }
      familyKeyring.set(key)
    } else {
      await this.accept(owner, familyId, dto.key_version)
    }
    await this.dropCommittedCandidate(owner, familyId, dto.key_version)
    return {
      familyId,
      keyVersion: dto.key_version,
      // The debt was recorded for the version committed with the old candidate; any newer current
      // version is the follow-up, even one whose commit answer never arrived, so it is settled then.
      // Read and removal are one locked step: a debt another tab records meanwhile is kept.
      rotationRequired: await this.followUps.settle(owner.userId, familyId, dto.key_version),
    }
  }

  /**
   * Records `keyVersion` as accepted, refusing it when another open accepted a newer one meanwhile
   * (opens of one family are not serialized) or when the browser would not store the mark.
   */
  private async accept(owner: Owner, familyId: string, keyVersion: number) {
    checkOwner(owner)
    const stored = await this.watermark.raise(owner.userId, familyId, keyVersion)
    checkOwner(owner)
    if (!stored) throw new FamilyKeyError({ reason: 'storageUnavailable' })
    const accepted = this.watermark.get(owner.userId, familyId)
    if (keyVersion < accepted) {
      throw new FamilyKeyError({ reason: 'rolledBack', served: keyVersion, accepted })
    }
  }

  /**
   * Opens a wrap of the family key. Its signer must be this user (their key comes from the session,
   * which login proved) or someone whose keys are verified here.
   */
  private async openWrap(
    owner: Owner,
    familyId: string,
    keyVersion: number,
    publicKey: string,
    wrap: string,
  ): Promise<FamilyKey> {
    const library = uangkuCrypto()
    const signer = await library.envelopeSigner(wrap)
    const signKeys = this.signKeysOf(owner, signer)
    if (signKeys.length === 0) {
      throw new FamilyKeyError({ reason: 'untrustedGranter', userId: signer })
    }
    try {
      return await library.openFamilyKey(
        owner.session,
        owner.userId,
        familyId,
        keyVersion,
        publicKey,
        wrap,
        signKeys,
      )
    } catch (error) {
      if (codeOf(error) === 'SIGNATURE_INVALID') {
        throw new FamilyKeyError({ reason: 'untrustedGranter', userId: signer })
      }
      throw error
    }
  }

  /** Signing keys that vouch for `writerId`: the session's own for this user, else the pins. */
  private signKeysOf(owner: Owner, writerId: string): string[] {
    if (writerId === owner.userId) return [owner.session.signPublicKeyBase64]
    return this.pins.signKeysOf(owner.userId, writerId)
  }

  /** A saved candidate for a version that is now current (or older) has done its job. */
  private async dropCommittedCandidate(owner: Owner, familyId: string, keyVersion: number) {
    try {
      // One step, outside the rotation lock: a successor another tab saved meanwhile is kept.
      await this.candidates.deleteUpTo(owner.userId, familyId, keyVersion)
    } catch {
      // No IndexedDB: there is no candidate to drop either.
    }
  }

  /** Reads a user's keys from the server and pins them, with their safety number. */
  private async observeMember(owner: Owner, userId: string) {
    const dto = (await familyApi.userKeys(userId)).data
    if (dto.id !== userId) throw new Error('The server answered with the keys of another user')
    return this.pinKeys(owner, userId, dto.public_key, dto.sign_public_key)
  }

  private async pinKeys(owner: Owner, userId: string, publicKey: string, signPublicKey: string) {
    const fingerprint = await uangkuCrypto().keyFingerprint(publicKey, signPublicKey)
    const pin = this.pins.observe(owner.userId, {
      userId,
      publicKey,
      signPublicKey,
      safetyNumber: fingerprint.safetyNumber,
    })
    return { ...pin, qrPayload: fingerprint.qrPayload }
  }

  /** A member who keeps the key, with their current keys; refused unless they are verified. */
  private async keptMember(owner: Owner, userId: string): Promise<FamilyMemberInput> {
    const pin = await this.observeMember(owner, userId)
    if (pin.status !== 'verified') throw new FamilyKeyError({ reason: 'untrustedMember', userId })
    return new FamilyMemberInput(userId, pin.publicKey, pin.signPublicKey, pin.safetyNumber)
  }

  /**
   * One rotation from the current version N to N + 1: start (or resume), take the saved candidate
   * for N + 1 or make and save a new one, re-seal every live record, then commit.
   */
  private async rotateOnce(
    owner: Owner,
    familyId: string,
    memberIds: string[],
    onProgress?: (progress: RotationProgress) => void,
  ): Promise<{ committed: number; keyVersion: number; dropped: boolean }> {
    await this.openCurrent(owner, familyId)
    const from = requireKey(familyId)
    const target = from.keyVersion + 1
    const members = await Promise.all(memberIds.map((id) => this.keptMember(owner, id)))

    let saved = await this.candidates.get(owner.userId, familyId)
    if (saved && saved.keyVersion !== target) {
      await this.candidates.delete(owner.userId, familyId)
      saved = null
    }
    const opened = saved ? await this.openCandidate(owner, saved) : null
    if (saved && !opened) {
      // The saved candidate does not open (changed or damaged): nothing staged for it may be committed.
      await this.candidates.delete(owner.userId, familyId)
      saved = null
    }
    try {
      await this.start(owner, familyId, target, opened !== null)
    } catch (error) {
      opened?.destroy()
      throw error
    }

    let candidate: RotationCandidate
    let to: FamilyKey
    if (saved && opened) {
      candidate = saved
      to = opened
    } else {
      const rotated = await uangkuCrypto().rotateFamilyKey(
        owner.session,
        owner.userId,
        from,
        members,
      )
      to = rotated.familyKey
      candidate = {
        familyId,
        keyVersion: rotated.keyVersion,
        publicKey: rotated.publicKeyBase64,
        memberKeys: rotated.memberKeys.map(toMemberKeyDto),
      }
      try {
        // Saved before anything is uploaded: every later try at this version reuses it.
        await this.candidates.put(owner.userId, candidate)
      } catch (error) {
        to.destroy()
        await abortIfOwner(owner, familyId)
        throw error
      }
    }

    try {
      candidate = await this.coverMembers(owner, to, candidate, members)
      const kept = new Set([owner.userId, ...memberIds])
      const memberKeys = candidate.memberKeys.filter((key) => kept.has(key.user_id))
      const dropped = candidate.memberKeys.some((key) => !kept.has(key.user_id))
      // Saved before the commit is sent: once it lands, the follow-up is owed even if this tab closes.
      if (dropped && !(await this.followUps.mark(owner.userId, familyId, target))) {
        throw new FamilyKeyError({ reason: 'storageUnavailable' })
      }
      await this.commit(owner, familyId, from, to, candidate, memberKeys, onProgress)

      if (!isCurrentOwner(owner)) throw new FamilyKeyError({ reason: 'keysChanged' })
      // The commit landed, but without the mark an older `my-key` would pass the check later: the
      // new key is not kept, and the failure is reported (the next open refuses it the same way).
      const stored = await this.watermark.raise(owner.userId, familyId, target)
      if (!isCurrentOwner(owner)) throw new FamilyKeyError({ reason: 'keysChanged' })
      if (!stored) throw new FamilyKeyError({ reason: 'storageUnavailable' })
      // Checked with no await before the install, as in `openCurrent`: when a newer version was
      // accepted while this commit was answered (another device rotated again), that key stays.
      if (target >= this.watermark.get(owner.userId, familyId)) familyKeyring.set(to)
      else to.destroy()
      await this.dropCommittedCandidate(owner, familyId, target)
      // `committed` is what this run published; `keyVersion` is the version current here now.
      const current = familyKeyring.get(familyId)?.keyVersion ?? target
      return { committed: target, keyVersion: Math.max(current, target), dropped }
    } catch (error) {
      if (familyKeyring.get(familyId) !== to) to.destroy()
      if (error instanceof FamilyKeyError && error.failure.reason === 'unverifiedRecord') {
        await abortIfOwner(owner, familyId)
      }
      if (error instanceof ApiError && error.status === 404) {
        throw new FamilyKeyError({ reason: 'rotationCancelled' })
      }
      throw error
    }
  }

  /** Opens the admin's own wrap of a saved candidate, or null when it does not open. */
  private async openCandidate(owner: Owner, saved: RotationCandidate): Promise<FamilyKey | null> {
    const own = saved.memberKeys.find((key) => key.user_id === owner.userId)
    if (!own) return null
    try {
      return await uangkuCrypto().openFamilyKey(
        owner.session,
        owner.userId,
        saved.familyId,
        saved.keyVersion,
        saved.publicKey,
        own.wrapped_private_key,
        [owner.session.signPublicKeyBase64],
      )
    } catch {
      return null
    }
  }

  /**
   * Starts the rotation to `target`, or resumes one this user started when its candidate is saved
   * here. Without the candidate, the running rotation may belong to this user's other device or a
   * tab that lost it: it is reported, never aborted on its own, since a commit from that run would
   * apply whatever a new run staged (the backend does not bind staged records to a candidate).
   */
  private async start(owner: Owner, familyId: string, target: number, hasCandidate: boolean) {
    // `apiRequest` takes the token of whoever is signed in when it starts: check right before it.
    checkOwner(owner)
    try {
      await familyApi.startRotation(familyId, target)
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error
      const conflict = (error.data ?? {}) as RotationConflictDto
      if (conflict.started_by === undefined && conflict.expires_at === undefined) {
        // `key_version` is not the stored one + 1: someone rotated since `my-key` was read.
        throw new FamilyKeyError({ reason: 'keysChanged' })
      }
      if (conflict.started_by === owner.userId && hasCandidate) return
      throw new FamilyKeyError({
        reason: 'rotationInProgress',
        startedBy: conflict.started_by ?? null,
        expiresAt: conflict.expires_at ?? null,
      })
    }
  }

  /**
   * Makes sure every kept member has a wrap sealed to their current public key: one who joined after
   * the candidate was made, or who replaced their keys (a commit 409 with `user_id`), gets a new wrap
   * of the same candidate. `rotateFamilyKey` is never called again for this version.
   */
  private async coverMembers(
    owner: Owner,
    to: FamilyKey,
    candidate: RotationCandidate,
    members: FamilyMemberInput[],
  ): Promise<RotationCandidate> {
    let memberKeys = candidate.memberKeys
    for (const member of members) {
      const wrap = memberKeys.find((key) => key.user_id === member.userId)
      if (wrap && wrap.recipient_public_key === member.publicKeyBase64) continue
      const granted = await uangkuCrypto().grantFamilyKey(owner.session, owner.userId, to, member)
      memberKeys = [
        ...memberKeys.filter((key) => key.user_id !== member.userId),
        toMemberKeyDto(granted),
      ]
    }
    if (memberKeys === candidate.memberKeys) return candidate
    const updated = { ...candidate, memberKeys }
    await this.candidates.put(owner.userId, updated)
    return updated
  }

  /** Re-seals the manifest and commits; a commit that finds records missing re-reads it. */
  private async commit(
    owner: Owner,
    familyId: string,
    from: FamilyKey,
    to: FamilyKey,
    candidate: RotationCandidate,
    memberKeys: MemberKeyDto[],
    onProgress?: (progress: RotationProgress) => void,
  ) {
    for (let attempt = 1; ; attempt++) {
      await this.reseal(owner, familyId, from, to, onProgress)
      checkOwner(owner)
      try {
        await familyApi.commitRotation(familyId, {
          public_key: candidate.publicKey,
          key_version: candidate.keyVersion,
          member_keys: memberKeys,
        })
        return
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409) throw error
        const conflict = (error.data ?? {}) as CommitConflictDto
        if (conflict.user_id !== undefined) {
          // Their keys changed after they were read: compare the new safety number first.
          await this.observeMember(owner, conflict.user_id)
          throw new FamilyKeyError({ reason: 'untrustedMember', userId: conflict.user_id })
        }
        if (conflict.missing === undefined || attempt >= COMMIT_ATTEMPTS) throw error
      }
    }
  }

  /** Re-seals every page of the manifest to the candidate and stages it, page by page. */
  private async reseal(
    owner: Owner,
    familyId: string,
    from: FamilyKey,
    to: FamilyKey,
    onProgress?: (progress: RotationProgress) => void,
  ) {
    let page = 1
    let lastPage = 1
    let done = 0
    do {
      const { data: records, meta } = (await familyApi.rotationRecords(familyId, page)).data
      const staged = await Promise.all(records.map((record) => this.rekey(owner, from, to, record)))
      checkOwner(owner)
      if (staged.length > 0) await familyApi.stageRotationRecords(familyId, staged)
      done += staged.length
      onProgress?.({ done, total: meta.total })
      lastPage = meta.last_page
      page++
    } while (page <= lastPage)
  }

  /**
   * Moves one record to the candidate, for its next revision. Its writer must verify with the keys
   * this device trusts; otherwise the rotation stops, and nothing is signed for it.
   */
  private async rekey(
    owner: Owner,
    from: FamilyKey,
    to: FamilyKey,
    record: RotationRecordDto,
  ): Promise<StagedRecordDto> {
    const library = uangkuCrypto()
    const writerId = await library.envelopeSigner(record.envelope)
    const unverified = new FamilyKeyError({
      reason: 'unverifiedRecord',
      record: { table: record.table, recordId: record.record_id, field: record.field, writerId },
    })
    const writerKeys = this.signKeysOf(owner, writerId)
    if (writerKeys.length === 0) throw unverified
    const context = (revision: number) =>
      new EnvelopeContextInput(record.table, record.record_id, record.field, record.scope, revision)
    try {
      const envelope = await library.rekeyFamilyEnvelope(
        owner.session,
        owner.userId,
        from,
        to,
        record.envelope,
        context(record.revision),
        writerKeys,
        context(record.revision + 1),
      )
      return {
        table: record.table,
        record_id: record.record_id,
        field: record.field,
        revision: record.revision + 1,
        envelope,
      }
    } catch (error) {
      if (codeOf(error) === 'SIGNATURE_INVALID') throw unverified
      throw error
    }
  }
}

function toMemberKeyDto(key: {
  userId: string
  wrappedPrivateKey: string
  recipientPublicKeyBase64: string
}): MemberKeyDto {
  return {
    user_id: key.userId,
    wrapped_private_key: key.wrappedPrivateKey,
    recipient_public_key: key.recipientPublicKeyBase64,
  }
}

function currentOwner(): Owner {
  const session = keyring.session
  const userId = keyring.userId
  if (!session || !userId || !keyring.isUnlocked) throw new Error('The keys are locked')
  return { session, userId }
}

function isCurrentOwner(owner: Owner): boolean {
  return keyring.session === owner.session && keyring.isUnlocked
}

/** A sign-out or another account changes the keys: nothing more is sent for what was started. */
function checkOwner(owner: Owner) {
  if (!isCurrentOwner(owner)) throw new FamilyKeyError({ reason: 'keysChanged' })
}

function requireKey(familyId: string): FamilyKey {
  const key = familyKeyring.get(familyId)
  if (!key) throw new FamilyKeyError({ reason: 'keysChanged' })
  return key
}

function codeOf(error: unknown): string | null {
  return error instanceof UangkuCryptoError ? error.code : null
}

/** Aborts with the token of the user who ran the rotation, and never with another account's. */
async function abortIfOwner(owner: Owner, familyId: string) {
  if (isCurrentOwner(owner)) await abortQuietly(familyId)
}

/** Drops the rotation in progress; none at all (404) is fine. */
async function abortQuietly(familyId: string) {
  try {
    await familyApi.abortRotation(familyId)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error
  }
}

let fallbackTail: Promise<unknown> = Promise.resolve()

/** One rotation per family at a time across this origin's tabs (Web Locks), else in this tab. */
function withRotationLock<T>(familyId: string, task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (locks?.request) {
    return locks.request(`uangku-family-rotation-${familyId}`, task) as Promise<T>
  }
  const run = fallbackTail.then(task, task)
  fallbackTail = run.catch(() => undefined)
  return run
}
