import { EnvelopeContextInput, type FamilyKey } from '@uangku/core-crypto'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { keyPins, type KeyPinStore } from '@/core/crypto/keyPins'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import { fetchAllPages } from '@/core/network/pagination'
import type { FamilyKeyRepository } from '../domain/FamilyKeyRepository'
import type { FamilyMemberRepository } from '../domain/FamilyMemberRepository'
import { FamilyKeyError } from '../domain/model/familyKeys'
import type {
  FamilyDetails,
  FamilyMember,
  OwnNameState,
  SealedName,
} from '../domain/model/familyMembers'
import { checkOwner, codeOf, currentOwner, type Owner } from './owner'
import type { FamilyMemberDto } from './remote/dto'
import { familyApi } from './remote/familyApi'
import { toLockedFailure } from './remote/mappers'

/** A name write is tried again once after a 409: another device wrote it, or the family rotated. */
const WRITE_ATTEMPTS = 2

export class FamilyMemberRepositoryImpl implements FamilyMemberRepository {
  /**
   * The highest revision seen per sealed name on this page. A lower one later on is a rollback (the
   * server serving an older, still validly signed name) and is not shown.
   */
  private readonly highest = new Map<string, number>()

  constructor(
    private readonly keys: FamilyKeyRepository,
    private readonly pins: KeyPinStore = keyPins,
  ) {}

  async getFamily(familyId: string): Promise<FamilyDetails> {
    const owner = currentOwner()
    const state = await this.keys.openFamilyKey(familyId)
    const dto = (await familyApi.get(familyId)).data
    const key = openKey(owner, familyId)
    const context = new EnvelopeContextInput('families', familyId, 'name', familyId, dto.revision)
    const name = await this.openName(
      owner,
      dto.name,
      `${familyId}|name`,
      dto.revision,
      (signKeys) => openWithAnyKey(key, dto.name, context, signKeys),
    )
    return {
      id: familyId,
      name,
      memberCount: dto.member_count,
      hasSecretKey: dto.has_secret_key,
      rotationRequired: state.rotationRequired || dto.rotation_required_at !== null,
    }
  }

  async getMembers(familyId: string): Promise<FamilyMember[]> {
    const owner = currentOwner()
    await this.keys.openFamilyKey(familyId)
    const { members, adminIds } = await this.readMembers(owner, familyId)
    const key = openKey(owner, familyId)
    return Promise.all(
      members.map(async (dto) => ({
        userId: dto.id,
        name: await this.memberName(owner, key, dto, adminIds),
        avatar: dto.avatar,
        role: dto.role,
        keyStatus: dto.key_status,
        joinedAt: dto.created_at,
      })),
    )
  }

  async renameFamily(familyId: string, name: string): Promise<void> {
    const owner = currentOwner()
    for (let attempt = 1; ; attempt++) {
      await this.keys.openFamilyKey(familyId)
      const revision = (await familyApi.get(familyId)).data.revision + 1
      const key = openKey(owner, familyId)
      const sealed = await uangkuCrypto().sealEnvelope(
        owner.session,
        owner.userId,
        key.publicKeyBase64,
        new EnvelopeContextInput('families', familyId, 'name', familyId, revision),
        name,
      )
      checkOwner(owner)
      try {
        await familyApi.rename(familyId, { name: sealed, revision, key_version: key.keyVersion })
        return
      } catch (error) {
        if (!isConflict(error) || attempt >= WRITE_ATTEMPTS) throw toLockedFailure(error)
      }
    }
  }

  async leaveFamily(familyId: string): Promise<void> {
    const owner = currentOwner()
    checkOwner(owner)
    try {
      await familyApi.leave(familyId)
    } catch (error) {
      // The answer may have been lost after the server took it (or an earlier try's was): a 409 is a
      // refusal, anything else asks whether the user is still a member.
      if (isConflict(error) || !(await hasLeft(familyId))) throw toLockedFailure(error)
    }
    // Another account may have signed in while this ran: its key stays.
    checkOwner(owner)
    familyKeyring.forget(familyId)
  }

  async removeMember(familyId: string, userId: string): Promise<void> {
    await this.write(currentOwner(), () => familyApi.revokeMember(familyId, userId))
  }

  async setAdmin(familyId: string, userId: string, admin: boolean): Promise<void> {
    await this.write(currentOwner(), () =>
      admin ? familyApi.grantAdmin(familyId, userId) : familyApi.revokeAdmin(familyId, userId),
    )
  }

  /** A membership change, which needs no family key: a locked member can still leave. */
  private async write(owner: Owner, request: () => Promise<unknown>) {
    checkOwner(owner)
    try {
      await request()
    } catch (error) {
      throw toLockedFailure(error)
    }
  }

  async setDisplayName(familyId: string, name: string): Promise<void> {
    const owner = currentOwner()
    for (let attempt = 1; ; attempt++) {
      await this.keys.openFamilyKey(familyId)
      const { self } = await this.readMembers(owner, familyId)
      try {
        await this.writeName(owner, familyId, self.display_name_revision + 1, name)
        return
      } catch (error) {
        if (!isConflict(error) || attempt >= WRITE_ATTEMPTS) throw toLockedFailure(error)
      }
    }
  }

  async refreshOwnName(familyId: string): Promise<OwnNameState> {
    const owner = currentOwner()
    await this.keys.openFamilyKey(familyId)
    const { self, adminIds } = await this.readMembers(owner, familyId)
    if (self.display_name === null) return 'nameNeeded'
    const name = await this.memberName(owner, openKey(owner, familyId), self, adminIds)
    if (name.state === 'none') return 'nameNeeded'
    // Their admin is not verified here: nothing is signed for a name this device cannot vouch for.
    if (name.state === 'unverified') return 'current'
    if ((await uangkuCrypto().envelopeSigner(self.display_name)) === owner.userId) return 'current'
    try {
      await this.writeName(owner, familyId, self.display_name_revision + 1, name.text)
    } catch (error) {
      // Someone wrote it or rotated meanwhile: the next visit looks again.
      if (isConflict(error)) return 'current'
      throw toLockedFailure(error)
    }
    return 'resealed'
  }

  private async writeName(owner: Owner, familyId: string, revision: number, name: string) {
    const key = openKey(owner, familyId)
    const sealed = await uangkuCrypto().sealEnvelope(
      owner.session,
      owner.userId,
      key.publicKeyBase64,
      new EnvelopeContextInput('family_members', owner.userId, 'display_name', familyId, revision),
      name,
    )
    checkOwner(owner)
    await familyApi.updateProfile(familyId, {
      display_name: sealed,
      revision,
      key_version: key.keyVersion,
    })
  }

  private async readMembers(owner: Owner, familyId: string) {
    const members = await fetchAllPages((page) => {
      checkOwner(owner)
      return familyApi.members(familyId, page)
    })
    checkOwner(owner)
    const self = members.find((member) => member.id === owner.userId)
    // Removed, or the account changed families, since the key was opened.
    if (!self) throw new FamilyKeyError({ reason: 'keysChanged' })
    const adminIds = members.filter((member) => member.role !== 'Member').map((admin) => admin.id)
    return { members, self, adminIds }
  }

  private async memberName(
    owner: Owner,
    key: FamilyKey,
    dto: FamilyMemberDto,
    adminIds: string[],
  ): Promise<SealedName> {
    const envelope = dto.display_name
    if (envelope === null) return { state: 'none' }
    const revision = dto.display_name_revision
    const id = `${key.familyId}|${dto.id}`
    return this.openName(owner, envelope, id, revision, (signKeys) =>
      uangkuCrypto().openFamilyMemberName(key, dto.id, revision, envelope, adminIds, signKeys),
    )
  }

  /** Opens one sealed name with the keys that vouch for its writer; the library checks the rest. */
  private async openName(
    owner: Owner,
    envelope: string,
    id: string,
    revision: number,
    open: (signKeys: string[]) => Promise<string | null | undefined>,
  ): Promise<SealedName> {
    let writerId: string | null = null
    try {
      writerId = await uangkuCrypto().envelopeSigner(envelope)
      const mark = `${owner.userId}|${id}`
      if (revision < (this.highest.get(mark) ?? 0)) return { state: 'unverified', writerId }
      const signKeys =
        writerId === owner.userId
          ? [owner.session.signPublicKeyBase64]
          : this.pins.signKeysOf(owner.userId, writerId)
      const text = await open(signKeys)
      if (!text) return { state: 'none' }
      // Another read may have opened a newer one meanwhile.
      if (revision < (this.highest.get(mark) ?? 0)) return { state: 'unverified', writerId }
      // Only what opened moves the mark, so a forged revision cannot hide the real name later.
      this.highest.set(mark, revision)
      return { state: 'shown', text }
    } catch (error) {
      if (codeOf(error) || error instanceof UntrustedWriter)
        return { state: 'unverified', writerId }
      throw error
    }
  }
}

/** A writer who reset their password has several keys that vouch for them; one must have signed. */
async function openWithAnyKey(
  key: FamilyKey,
  envelope: string,
  context: EnvelopeContextInput,
  signKeys: string[],
): Promise<string> {
  for (const [index, signKey] of signKeys.entries()) {
    try {
      return await uangkuCrypto().openFamilyEnvelope(key, envelope, context, signKey)
    } catch (error) {
      if (codeOf(error) !== 'SIGNATURE_INVALID' || index === signKeys.length - 1) throw error
    }
  }
  throw new UntrustedWriter()
}

/** Nobody's keys vouch for the writer here. */
class UntrustedWriter extends Error {}

function openKey(owner: Owner, familyId: string): FamilyKey {
  checkOwner(owner)
  const key = familyKeyring.get(familyId)
  if (!key) throw new FamilyKeyError({ reason: 'keysChanged' })
  return key
}

/** A member can read the family, anyone else gets 403 or 404. */
async function hasLeft(familyId: string): Promise<boolean> {
  try {
    await familyApi.get(familyId)
    return false
  } catch (error) {
    return error instanceof ApiError && (error.status === 403 || error.status === 404)
  }
}

function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409
}
