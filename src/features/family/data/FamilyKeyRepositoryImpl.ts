import {
  EnvelopeContextInput,
  FamilyMemberInput,
  FamilySecretInput,
  type FamilyKey,
  type FamilySecretWrapResult,
  type RotatedFamilyKeyResult,
} from '@uangku/core-crypto'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { keyPins, type KeyPinStore } from '@/core/crypto/keyPins'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import { fetchAllPages } from '@/core/network/pagination'
import type { FamilyKeyRepository } from '../domain/FamilyKeyRepository'
import {
  FamilyKeyError,
  type CreatedFamily,
  type FamilyKeyState,
  type MemberSafetyNumber,
  type OwnSafetyNumber,
  type RotationOptions,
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
  ConflictDto,
  MemberKeyDto,
  RotationConflictDto,
  RotationRecordDto,
  SecretWrapBody,
  SecretWrapDto,
  StagedRecordDto,
} from './remote/dto'
import { familyApi } from './remote/familyApi'
import { toLockedFailure } from './remote/mappers'
import { checkOwner, codeOf, currentOwner, isCurrentOwner, type Owner } from './owner'

/** How often a commit refused for something this client can redo (409) is sent again. */
const COMMIT_ATTEMPTS = 3

/** One rotation on its way to the commit. */
interface RotationRun {
  owner: Owner
  familyId: string
  rotationId: string
  from: FamilyKey
  to: FamilyKey
  candidate: RotationCandidate
  /** The candidate's wraps without those of members who are no longer kept. */
  memberKeys: MemberKeyDto[]
  /** The Family Secret Key this run installs; null when it carries the current one, or none. */
  newSecretKey: string | null
  /** The family's current admins, read once and only when the manifest holds a member's name. */
  adminIds: () => Promise<string[]>
  onProgress?: (progress: RotationProgress) => void
}

export interface FamilyKeyRepositoryDeps {
  candidates: RotationCandidateStore
  watermark: FamilyKeyWatermark
  /** The same rule for the Family Secret Key's `secret_generation`. */
  secretWatermark: FamilyKeyWatermark
  pins: KeyPinStore
  followUps: FollowUpRotationStore
}

/**
 * The family key lifecycle on the web (backend `docs/encryption.md` §9 and §9.1, core lib
 * `docs/core_crypto.md`). Opened keys live in `familyKeyring`; trust in other members comes from
 * `keyPins`, never from the response that carries their keys or their envelopes.
 */
/** How often a create that did not answer asks whether the family exists. */
const CREATE_CHECKS = 2

export class FamilyKeyRepositoryImpl implements FamilyKeyRepository {
  private readonly candidates: RotationCandidateStore
  private readonly watermark: FamilyKeyWatermark
  private readonly secretWatermark: FamilyKeyWatermark
  private readonly pins: KeyPinStore
  private readonly followUps: FollowUpRotationStore

  constructor(deps: Partial<FamilyKeyRepositoryDeps> = {}) {
    this.candidates = deps.candidates ?? new IndexedDbRotationCandidateStore()
    this.watermark = deps.watermark ?? new LocalFamilyKeyWatermark()
    this.secretWatermark =
      deps.secretWatermark ?? new LocalFamilyKeyWatermark('uangku.family-secret-generation')
    this.pins = deps.pins ?? keyPins
    this.followUps = deps.followUps ?? new LocalFollowUpRotationStore()
  }

  async createFamily(name: string): Promise<CreatedFamily> {
    const owner = currentOwner()
    const id = crypto.randomUUID()
    const library = uangkuCrypto()
    const secretKey = await library.generateSecretKey()
    const created = await library.createFamilyKey(owner.session, owner.userId, id)
    try {
      const secret = await library.sealFamilySecret(
        owner.session,
        owner.userId,
        created.familyKey,
        secretKey,
        1,
      )
      const sealedName = await library.sealEnvelope(
        owner.session,
        owner.userId,
        created.publicKeyBase64,
        new EnvelopeContextInput('families', id, 'name', id, 1),
        name,
      )
      checkOwner(owner)
      try {
        await familyApi.create({
          id,
          name: sealedName,
          public_key: created.publicKeyBase64,
          wrapped_private_key: created.wrappedPrivateKey,
          secret_wrapped_private_key: secret.secretWrappedPrivateKey,
          secret_kek: secret.secretKek,
        })
      } catch (error) {
        // The answer may have been lost after the server committed: the key made here is then the
        // only copy of the Secret Key, so it is kept when the family is there.
        if (!(await this.committedDespite(error, id))) throw error
      }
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
      !(await this.secretWatermark.raise(owner.userId, id, 1)) ||
      !isCurrentOwner(owner)
    ) {
      created.familyKey.destroy()
      return { familyId: id, secretKey }
    }
    familyKeyring.set(created.familyKey)
    return { familyId: id, secretKey }
  }

  /**
   * Whether `POST /family` made the family although it did not answer (offline, a timeout, a 5xx).
   * A refusal (4xx) made nothing. Asks the server for the family by the id this attempt chose: a member
   * can read it, anyone else gets 403 or 404. When that cannot be told either, the attempt counts as
   * failed: nothing more can be known here.
   */
  private async committedDespite(error: unknown, familyId: string): Promise<boolean> {
    if (!(error instanceof ApiError) || (error.status !== 0 && error.status < 500)) return false
    for (let attempt = 0; attempt < CREATE_CHECKS; attempt++) {
      try {
        await familyApi.get(familyId)
        return true
      } catch (check) {
        if (check instanceof ApiError && (check.status === 403 || check.status === 404))
          return false
      }
    }
    return false
  }

  async openFamilyKey(familyId: string): Promise<FamilyKeyState> {
    const owner = currentOwner()
    return this.openCurrent(owner, familyId)
  }

  async openFamilyKeyWithSecret(
    familyId: string,
    secretKey: string,
    familyKeyFingerprint: string | null,
  ): Promise<FamilyKeyState> {
    const owner = currentOwner()
    // The wrap does not say whether a rotation is owed: an admin opening the key this way is told.
    const { rotation_required_at } = (await familyApi.myKey(familyId)).data
    const wrap = await this.readSecretWrap(owner, familyId)
    const granted = await this.openWithSecret(
      owner,
      familyId,
      wrap,
      secretKey,
      familyKeyFingerprint,
    )
    try {
      checkOwner(owner)
      await familyApi.selfGrant(familyId, {
        wrapped_private_key: granted.ownMemberKey.wrappedPrivateKey,
        recipient_public_key: granted.ownMemberKey.recipientPublicKeyBase64,
        key_version: granted.familyKey.keyVersion,
      })
    } catch (error) {
      const conflict = conflictOf(error)
      // An admin granted the key meanwhile, or an earlier try landed: the key opened all the same.
      if (conflict?.reason !== 'already_granted') {
        granted.familyKey.destroy()
        // The family rotated, or this user's own keys were replaced on another device.
        if (conflict) throw new FamilyKeyError({ reason: 'keysChanged' })
        throw toLockedFailure(error)
      }
    }
    try {
      await this.acceptGeneration(owner, familyId, wrap.secret_generation)
    } catch (error) {
      granted.familyKey.destroy()
      throw error
    }
    await this.install(owner, familyId, granted.familyKey)
    const owed = await this.followUps.settle(owner.userId, familyId, wrap.key_version)
    // A sign-out during that wait wiped the key that was just installed.
    checkOwner(owner)
    return {
      familyId,
      keyVersion: wrap.key_version,
      rotationRequired: owed || rotation_required_at !== null,
      hasSecretKey: true,
      secretGeneration: wrap.secret_generation,
    }
  }

  async checkSecretKey(familyId: string, secretKey: string): Promise<void> {
    const owner = currentOwner()
    const state = await this.openCurrent(owner, familyId)
    if (!state.hasSecretKey) throw new FamilyKeyError({ reason: 'noSecretKey' })
    const current = requireKey(familyId)
    const wrap = await this.readSecretWrap(owner, familyId)
    const opened = await this.openWithSecret(owner, familyId, wrap, secretKey, null)
    const same = opened.familyKey.publicKeyBase64 === current.publicKeyBase64
    opened.familyKey.destroy()
    if (!same) throw new FamilyKeyError({ reason: 'keysChanged' })
    await this.acceptGeneration(owner, familyId, wrap.secret_generation)
  }

  async changeSecretKey(familyId: string): Promise<string> {
    const owner = currentOwner()
    const state = await this.openCurrent(owner, familyId)
    this.checkGeneration(owner, familyId, state.secretGeneration)
    const key = requireKey(familyId)
    const secretKey = await uangkuCrypto().generateSecretKey()
    const wrap = await this.sealSecret(owner, key, secretKey, state.secretGeneration + 1)
    checkOwner(owner)
    try {
      await familyApi.changeSecret(familyId, { ...wrap, key_version: key.keyVersion })
    } catch (error) {
      if (conflictOf(error)) throw new FamilyKeyError({ reason: 'keysChanged' })
      // Only this call knows the new Secret Key: when the answer was lost, ask whether it landed.
      if (!isAmbiguous(error) || !(await this.isStored(owner, familyId, wrap))) {
        throw toLockedFailure(error)
      }
    }
    if (!(await this.secretWatermark.raise(owner.userId, familyId, wrap.secret_generation))) {
      throw new FamilyKeyError({ reason: 'storageUnavailable', newSecretKey: secretKey })
    }
    return secretKey
  }

  /** Whether the server's current wrap is this one: a wrap is never the same twice. */
  private async isStored(owner: Owner, familyId: string, wrap: SecretWrapBody): Promise<boolean> {
    if (!isCurrentOwner(owner)) return false
    try {
      const { data } = await familyApi.secretWrap(familyId)
      return (
        data.secret_generation === wrap.secret_generation &&
        data.secret_wrapped_private_key === wrap.secret_wrapped_private_key
      )
    } catch {
      return false
    }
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

  async ownSafetyNumber(): Promise<OwnSafetyNumber> {
    const owner = currentOwner()
    const fingerprint = await uangkuCrypto().keyFingerprint(
      owner.session.publicKeyBase64,
      owner.session.signPublicKeyBase64,
    )
    checkOwner(owner)
    return { safetyNumber: fingerprint.safetyNumber, qrPayload: fingerprint.qrPayload }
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
      try {
        await familyApi.grantMemberKey(familyId, {
          user_id: wrap.userId,
          wrapped_private_key: wrap.wrappedPrivateKey,
          recipient_public_key: wrap.recipientPublicKeyBase64,
          key_version: key.keyVersion,
        })
      } catch (error) {
        // They opened the key with the Family Secret Key meanwhile, or replaced their keys: the others
        // still get theirs, and the next read of the pending members tells which it was.
        if (conflictOf(error)?.user_id === member.user_id) continue
        throw toLockedFailure(error)
      }
      granted.push(member.user_id)
    }
    return granted
  }

  async rotateFamilyKey(
    familyId: string,
    memberIds: string[],
    options: RotationOptions = {},
  ): Promise<RotationResult> {
    const owner = currentOwner()
    const kept = memberIds.filter((id) => id !== owner.userId)
    // Two tabs rotating the same family would each stage their own candidate's envelopes.
    return withRotationLock(familyId, async () => {
      const first = await this.rotateOnce(owner, familyId, kept, options)
      if (!first.owesFollowUp) {
        // Any rotation with a fresh candidate is the follow-up an earlier run may still owe.
        await this.followUps.clear(owner.userId, familyId, first.committed)
        return {
          keyVersion: first.keyVersion,
          rotatedAgain: false,
          newSecretKey: first.newSecretKey,
        }
      }
      // Someone who is gone may open the saved candidate (their wrap, or the former Secret Key): what
      // was sealed under it may be readable by them, so rotate once more with a fresh candidate (revoke
      // first, then rotate). That debt was saved before the commit, so a closed tab still reports it
      // (`rotationRequired`).
      const second = await this.rotateOnce(owner, familyId, kept, options)
      await this.followUps.clear(owner.userId, familyId, second.committed)
      return {
        keyVersion: second.keyVersion,
        rotatedAgain: true,
        newSecretKey: second.newSecretKey,
      }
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
      await this.install(owner, familyId, key)
    } else {
      await this.accept(owner, familyId, dto.key_version)
    }
    await this.dropCommittedCandidate(owner, familyId, dto.key_version)
    // The debt was recorded for the version committed with the old candidate; any newer current
    // version is the follow-up, even one whose commit answer never arrived, so it is settled then.
    // Read and removal are one locked step: a debt another tab records meanwhile is kept.
    const owed = await this.followUps.settle(owner.userId, familyId, dto.key_version)
    return {
      familyId,
      keyVersion: dto.key_version,
      rotationRequired: owed || dto.rotation_required_at !== null,
      hasSecretKey: dto.has_secret_key,
      secretGeneration: dto.secret_generation,
    }
  }

  /** Accepts an opened key as current and keeps it, or destroys it and rejects. */
  private async install(owner: Owner, familyId: string, key: FamilyKey) {
    const keyVersion = key.keyVersion
    try {
      await this.accept(owner, familyId, keyVersion)
    } catch (error) {
      key.destroy()
      throw error
    }
    // Checked again with no await before the install: an older key never replaces a newer one.
    const accepted = this.watermark.get(owner.userId, familyId)
    if (keyVersion < accepted || !isCurrentOwner(owner)) {
      key.destroy()
      throw new FamilyKeyError(
        isCurrentOwner(owner)
          ? { reason: 'rolledBack', served: keyVersion, accepted }
          : { reason: 'keysChanged' },
      )
    }
    familyKeyring.set(key)
  }

  /** The family key sealed under the Family Secret Key, refused when older than one seen before. */
  private async readSecretWrap(owner: Owner, familyId: string): Promise<SecretWrapDto> {
    checkOwner(owner)
    let wrap: SecretWrapDto
    try {
      wrap = (await familyApi.secretWrap(familyId)).data
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw new FamilyKeyError({ reason: 'noSecretKey' })
      }
      throw error
    }
    checkOwner(owner)
    const accepted = this.watermark.get(owner.userId, familyId)
    if (wrap.key_version < accepted) {
      throw new FamilyKeyError({ reason: 'rolledBack', served: wrap.key_version, accepted })
    }
    this.checkGeneration(owner, familyId, wrap.secret_generation)
    return wrap
  }

  /**
   * The server's `secret_generation` may not fall below one this device opened or wrote. The mark is
   * raised only by those, never by the number alone. The key version's mark does not cover it: a new
   * Secret Key without a rotation leaves the version as it is.
   */
  private checkGeneration(owner: Owner, familyId: string, served: number) {
    const accepted = this.secretWatermark.get(owner.userId, familyId)
    if (served < accepted) {
      throw new FamilyKeyError({ reason: 'secretRolledBack', served, accepted })
    }
  }

  /** Records a generation that was opened, refused when it cannot be stored or a newer one came. */
  private async acceptGeneration(owner: Owner, familyId: string, generation: number) {
    checkOwner(owner)
    const stored = await this.secretWatermark.raise(owner.userId, familyId, generation)
    checkOwner(owner)
    if (!stored) throw new FamilyKeyError({ reason: 'storageUnavailable' })
    this.checkGeneration(owner, familyId, generation)
  }

  private async openWithSecret(
    owner: Owner,
    familyId: string,
    wrap: SecretWrapDto,
    secretKey: string,
    familyKeyFingerprint: string | null,
  ) {
    try {
      return await uangkuCrypto().selfGrantFamilyKey(
        owner.session,
        owner.userId,
        familyId,
        wrap.key_version,
        wrap.secret_generation,
        wrap.public_key,
        wrap.secret_wrapped_private_key,
        secretKey,
        familyKeyFingerprint,
      )
    } catch (error) {
      switch (codeOf(error)) {
        case 'INTEGRITY_CHECK_FAILURE':
        case 'INVALID_SECRET_KEY_FORMAT':
          throw new FamilyKeyError({ reason: 'wrongSecretKey' })
        case 'UNTRUSTED_KEY':
        case 'KEY_MISMATCH':
          throw new FamilyKeyError({ reason: 'familyKeyMismatch' })
      }
      throw error
    }
  }

  private async sealSecret(
    owner: Owner,
    key: FamilyKey,
    secretKey: string,
    generation: number,
  ): Promise<SecretWrapBody> {
    return toSecretWrapBody(
      await uangkuCrypto().sealFamilySecret(
        owner.session,
        owner.userId,
        key,
        secretKey,
        generation,
      ),
    )
  }

  /**
   * The family's current secret for a rotation, from `secret_kek`, so no one types it. Its signer must
   * be trusted here like the signer of any wrap.
   */
  private async currentSecret(owner: Owner, from: FamilyKey): Promise<FamilySecretInput> {
    const wrap = await this.readSecretWrap(owner, from.familyId)
    // `secret_kek` is missing once this user is no longer an admin.
    if (wrap.key_version !== from.keyVersion || !wrap.secret_kek) {
      throw new FamilyKeyError({ reason: 'keysChanged' })
    }
    const signer = await uangkuCrypto().envelopeSigner(wrap.secret_kek)
    const signKeys = this.signKeysOf(owner, signer)
    if (signKeys.length === 0) {
      throw new FamilyKeyError({ reason: 'untrustedGranter', userId: signer })
    }
    return new FamilySecretInput(
      wrap.secret_generation,
      wrap.secret_wrapped_private_key,
      wrap.secret_kek,
      signKeys,
      null,
    )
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
   *
   * Nothing here aborts a rotation: `DELETE …/rotation` names none, so it could cancel another
   * device's. One that cannot go on is left to expire, or to the user (`abortRotation`).
   */
  private async rotateOnce(
    owner: Owner,
    familyId: string,
    memberIds: string[],
    { changeSecretKey = false, onProgress }: RotationOptions,
  ): Promise<{
    committed: number
    keyVersion: number
    owesFollowUp: boolean
    newSecretKey: string | null
  }> {
    const state = await this.openCurrent(owner, familyId)
    this.checkGeneration(owner, familyId, state.secretGeneration)
    const from = requireKey(familyId)
    const target = from.keyVersion + 1
    const members = await Promise.all(memberIds.map((id) => this.keptMember(owner, id)))
    const kept = new Set([owner.userId, ...memberIds])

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

    const dropped = saved?.memberKeys.some((key) => !kept.has(key.user_id)) ?? false
    // A saved candidate may have been sent sealed under the current secret, or wrapped for someone who
    // is gone: it is committed with the current secret, and the new one waits for the rotation after
    // it, whose key they never saw (backend `docs/encryption.md` §9.2).
    const mayChange = !saved || (saved.changesSecret === true && !dropped)
    // Whoever left still knows the Secret Key: a rotation that carried it over would let them in again.
    const plan = (someoneLeft: boolean) => {
      const needsNewSecret = changeSecretKey || (state.hasSecretKey && someoneLeft)
      const changesSecret = needsNewSecret && mayChange
      return { changesSecret, owesFollowUp: dropped || (needsNewSecret && !changesSecret) }
    }
    let { changesSecret, owesFollowUp } = plan(state.rotationRequired)

    let to: FamilyKey | null = opened
    try {
      // Read before the start: a secret that cannot be opened must not leave the family locked.
      const secret =
        state.hasSecretKey && !changesSecret && !carriesSecret(saved, state)
          ? await this.currentSecret(owner, from)
          : null
      const rotationId = await this.start(owner, familyId, target, saved?.rotationId)
      if (state.hasSecretKey && !changesSecret && !owesFollowUp) {
        // Someone may have left between the first read and the start. After the start they cannot
        // without cancelling this rotation, so this answer holds until the commit.
        const { data } = await familyApi.myKey(familyId)
        checkOwner(owner)
        if (data.rotation_required_at !== null) ({ changesSecret, owesFollowUp } = plan(true))
      }

      let candidate: RotationCandidate
      let newSecretKey: string | null = null
      if (saved && opened) {
        candidate = { ...saved, rotationId }
        if (changesSecret) {
          // The Secret Key made with it was never saved: another one, on the same candidate.
          newSecretKey = await uangkuCrypto().generateSecretKey()
          const generation = state.secretGeneration + 1
          candidate.secretWrap = await this.sealSecret(owner, opened, newSecretKey, generation)
        } else {
          candidate.changesSecret = false
          if (secret) candidate.secretWrap = await this.resealSecret(owner, from, opened, secret)
          else if (!state.hasSecretKey) delete candidate.secretWrap
        }
      } else {
        const rotated = await this.makeCandidate(owner, from, members, state, changesSecret, secret)
        to = rotated.familyKey
        newSecretKey = rotated.newSecretKey ?? null
        candidate = {
          familyId,
          keyVersion: rotated.keyVersion,
          publicKey: rotated.publicKeyBase64,
          memberKeys: rotated.memberKeys.map(toMemberKeyDto),
          rotationId,
          ...(rotated.secretWrap && { secretWrap: toSecretWrapBody(rotated.secretWrap) }),
          changesSecret,
        }
      }
      const key = to as FamilyKey
      // Saved before anything is uploaded: every later try at this version reuses it.
      await this.candidates.put(owner.userId, candidate)
      candidate = await this.coverMembers(owner, key, candidate, members)

      // Saved before the commit is sent: once it lands, the follow-up is owed even if this tab closes.
      if (owesFollowUp && !(await this.followUps.mark(owner.userId, familyId, target))) {
        throw new FamilyKeyError({ reason: 'storageUnavailable' })
      }
      let adminIds: Promise<string[]> | null = null
      const run: RotationRun = {
        owner,
        familyId,
        rotationId,
        from,
        to: key,
        candidate,
        memberKeys: candidate.memberKeys.filter((wrap) => kept.has(wrap.user_id)),
        newSecretKey,
        adminIds: () => (adminIds ??= this.readAdminIds(owner, familyId)),
        onProgress,
      }
      await this.commit(run)

      if (!isCurrentOwner(owner)) throw new FamilyKeyError({ reason: 'keysChanged' })
      // The commit landed, but without the mark an older `my-key` would pass the check later: the
      // new key is not kept, and the failure is reported (the next open refuses it the same way).
      const generation = run.candidate.secretWrap?.secret_generation ?? 0
      const stored =
        (await this.watermark.raise(owner.userId, familyId, target)) &&
        (generation === 0 || (await this.secretWatermark.raise(owner.userId, familyId, generation)))
      if (!isCurrentOwner(owner)) throw new FamilyKeyError({ reason: 'keysChanged' })
      if (!stored) {
        throw new FamilyKeyError({
          reason: 'storageUnavailable',
          ...(newSecretKey !== null && { newSecretKey }),
        })
      }
      // Checked with no await before the install, as in `openCurrent`: when a newer version was
      // accepted while this commit was answered (another device rotated again), that key stays.
      if (target >= this.watermark.get(owner.userId, familyId)) familyKeyring.set(key)
      else key.destroy()
      await this.dropCommittedCandidate(owner, familyId, target)
      // `committed` is what this run published; `keyVersion` is the version current here now.
      const current = familyKeyring.get(familyId)?.keyVersion ?? target
      return {
        committed: target,
        keyVersion: Math.max(current, target),
        owesFollowUp,
        newSecretKey,
      }
    } catch (error) {
      if (to && familyKeyring.get(familyId) !== to) to.destroy()
      if (conflictOf(error)?.reason === 'rotation_replaced') {
        // This user started another one elsewhere. Its id is not this run's: never send these
        // envelopes under it, and do not offer the old id again.
        await this.forgetRotation(owner, familyId)
        throw new FamilyKeyError({
          reason: 'rotationInProgress',
          startedBy: owner.userId,
          expiresAt: null,
        })
      }
      if (error instanceof ApiError && error.status === 404) {
        throw new FamilyKeyError({ reason: 'rotationCancelled' })
      }
      throw error
    }
  }

  /** A fresh key pair for the next version, with the Family Secret Key it needs. */
  private async makeCandidate(
    owner: Owner,
    from: FamilyKey,
    members: FamilyMemberInput[],
    state: FamilyKeyState,
    changesSecret: boolean,
    secret: FamilySecretInput | null,
  ): Promise<RotatedFamilyKeyResult> {
    const library = uangkuCrypto()
    const { session, userId } = owner
    if (changesSecret) {
      const generation = state.secretGeneration
      return library.rotateFamilyKeyWithNewSecret(session, userId, from, members, generation)
    }
    if (secret) return library.rotateFamilyKeyWithSecret(session, userId, from, members, secret)
    return library.rotateFamilyKey(session, userId, from, members)
  }

  /** The current Family Secret Key's wrap of a candidate that already exists. */
  private async resealSecret(
    owner: Owner,
    from: FamilyKey,
    to: FamilyKey,
    secret: FamilySecretInput,
  ): Promise<SecretWrapBody> {
    return toSecretWrapBody(
      await uangkuCrypto().resealFamilySecret(owner.session, owner.userId, from, to, secret),
    )
  }

  /** The users who may sign another member's name (backend `docs/encryption.md` §9.4). */
  private async readAdminIds(owner: Owner, familyId: string): Promise<string[]> {
    const admins = await fetchAllPages((page) => {
      checkOwner(owner)
      return familyApi.admins(familyId, page)
    })
    return admins.map((admin) => admin.id)
  }

  private async forgetRotation(owner: Owner, familyId: string) {
    try {
      const saved = await this.candidates.get(owner.userId, familyId)
      if (!saved) return
      delete saved.rotationId
      await this.candidates.put(owner.userId, saved)
    } catch {
      // Still saved with the old id: the server refuses it the same way next time.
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
   * Starts the rotation to `target` and returns its id, or resumes the one `savedId` names when this
   * user's rotation is still running. The 409 does not tell its id, so without a saved one (another
   * device, or an answer that was lost) it is reported, never aborted. Should `savedId` be a former
   * one, the first batch is refused (`rotation_replaced`).
   */
  private async start(
    owner: Owner,
    familyId: string,
    target: number,
    savedId: string | undefined,
  ): Promise<string> {
    // `apiRequest` takes the token of whoever is signed in when it starts: check right before it.
    checkOwner(owner)
    try {
      return (await familyApi.startRotation(familyId, target)).data.id
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error
      const conflict = (error.data ?? {}) as RotationConflictDto
      if (conflict.started_by === undefined && conflict.expires_at === undefined) {
        // `key_version` is not the stored one + 1: someone rotated since `my-key` was read.
        throw new FamilyKeyError({ reason: 'keysChanged' })
      }
      if (conflict.started_by === owner.userId && savedId) return savedId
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

  /**
   * Re-seals the manifest and commits. A commit that finds records missing re-reads it, and one that
   * finds the Family Secret Key changed seals the same candidate again; neither makes a new candidate.
   */
  private async commit(run: RotationRun) {
    const { owner, familyId } = run
    let staged = false
    for (let attempt = 1; ; attempt++) {
      if (!staged) await this.reseal(run)
      staged = true
      checkOwner(owner)
      const { candidate } = run
      try {
        await familyApi.commitRotation(familyId, {
          rotation_id: run.rotationId,
          public_key: candidate.publicKey,
          key_version: candidate.keyVersion,
          member_keys: run.memberKeys,
          ...candidate.secretWrap,
          ...(candidate.changesSecret && { secret_change: true as const }),
        })
        return
      } catch (error) {
        const conflict = conflictOf(error)
        if (!conflict) {
          // Only this run knows the new Secret Key: when the answer was lost, ask whether it landed.
          if (run.newSecretKey && isAmbiguous(error) && (await this.landed(run))) return
          throw error
        }
        if (conflict.user_id !== undefined) {
          // Their keys changed after they were read: compare the new safety number first.
          await this.observeMember(owner, conflict.user_id)
          throw new FamilyKeyError({ reason: 'untrustedMember', userId: conflict.user_id })
        }
        if (attempt >= COMMIT_ATTEMPTS) throw error
        if (conflict.missing !== undefined) staged = false
        else if (isSecretConflict(conflict)) await this.refreshSecret(run)
        else throw error
      }
    }
  }

  /** Whether the server's current family key is this run's candidate. */
  private async landed({ owner, familyId, candidate }: RotationRun): Promise<boolean> {
    if (!isCurrentOwner(owner)) return false
    try {
      const { data } = await familyApi.myKey(familyId)
      return data.key_version === candidate.keyVersion && data.public_key === candidate.publicKey
    } catch {
      return false
    }
  }

  /** Seals the candidate under the secret that is current now (or the next one), and saves that. */
  private async refreshSecret(run: RotationRun) {
    const { owner, familyId, from, to } = run
    const { data } = await familyApi.myKey(familyId)
    checkOwner(owner)
    this.checkGeneration(owner, familyId, data.secret_generation)
    const candidate = { ...run.candidate }
    if (run.newSecretKey) {
      const generation = data.secret_generation + 1
      candidate.secretWrap = await this.sealSecret(owner, to, run.newSecretKey, generation)
    } else if (data.has_secret_key) {
      const secret = await this.currentSecret(owner, from)
      candidate.secretWrap = await this.resealSecret(owner, from, to, secret)
    } else {
      delete candidate.secretWrap
    }
    await this.candidates.put(owner.userId, candidate)
    run.candidate = candidate
  }

  /** Re-seals every page of the manifest to the candidate and stages it, page by page. */
  private async reseal(run: RotationRun) {
    const { owner, familyId, rotationId, onProgress } = run
    let page = 1
    let lastPage = 1
    let done = 0
    do {
      const { data: records, meta } = (await familyApi.rotationRecords(familyId, page)).data
      const staged = await Promise.all(records.map((record) => this.rekey(run, record)))
      checkOwner(owner)
      if (staged.length > 0) await familyApi.stageRotationRecords(familyId, rotationId, staged)
      done += staged.length
      onProgress?.({ done, total: meta.total })
      lastPage = meta.last_page
      page++
    } while (page <= lastPage)
  }

  /**
   * Moves one record to the candidate, for its next revision. Its writer must verify with the keys
   * this device trusts; otherwise the rotation stops, and nothing is signed for it. The one exception
   * is a member's name signed by someone who may not: the library seals an empty name in its place.
   */
  private async rekey(
    { owner, from, to, adminIds }: RotationRun,
    record: RotationRecordDto,
  ): Promise<StagedRecordDto> {
    const library = uangkuCrypto()
    const writerId = await library.envelopeSigner(record.envelope)
    const unverified = new FamilyKeyError({
      reason: 'unverifiedRecord',
      record: { table: record.table, recordId: record.record_id, field: record.field, writerId },
    })
    const writerKeys = this.signKeysOf(owner, writerId)
    const admins = record.table === 'family_members' ? await adminIds() : null
    const maySign = !admins || writerId === record.record_id || admins.includes(writerId)
    if (maySign && writerKeys.length === 0) throw unverified
    const context = (revision: number) =>
      new EnvelopeContextInput(record.table, record.record_id, record.field, record.scope, revision)
    try {
      const envelope = admins
        ? await library.rekeyFamilyMemberName(
            owner.session,
            owner.userId,
            from,
            to,
            record.record_id,
            record.revision,
            record.envelope,
            admins,
            writerKeys,
          )
        : await library.rekeyFamilyEnvelope(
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

/** Whether a saved candidate already holds the wrap of the Family Secret Key that is current. */
function carriesSecret(saved: RotationCandidate | null, state: FamilyKeyState): boolean {
  return (
    saved !== null &&
    !saved.changesSecret &&
    saved.secretWrap?.secret_generation === state.secretGeneration
  )
}

function isSecretConflict({ reason }: ConflictDto): boolean {
  return (
    reason === 'secret_wrap_required' ||
    reason === 'secret_generation_changed' ||
    reason === 'no_secret_key'
  )
}

/** No answer, or one that does not say whether the request took effect. */
function isAmbiguous(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500)
}

/** The `data` of a 409, or null for any other error. */
function conflictOf(error: unknown): ConflictDto | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null
  return (error.data ?? {}) as ConflictDto
}

function toSecretWrapBody(wrap: FamilySecretWrapResult): SecretWrapBody {
  return {
    secret_wrapped_private_key: wrap.secretWrappedPrivateKey,
    secret_kek: wrap.secretKek,
    secret_generation: wrap.secretGeneration,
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

function requireKey(familyId: string): FamilyKey {
  const key = familyKeyring.get(familyId)
  if (!key) throw new FamilyKeyError({ reason: 'keysChanged' })
  return key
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
