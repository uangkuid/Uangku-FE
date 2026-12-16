import type { FamilyInvite, FamilyInviteQr } from '@uangku/core-crypto'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import type { FamilyInviteRepository } from '../domain/FamilyInviteRepository'
import type { FamilyKeyRepository } from '../domain/FamilyKeyRepository'
import {
  FamilyInviteError,
  type FamilyInvitation,
  type InviteCode,
  type InvitePreview,
  type JoinedFamily,
  type NewInvite,
} from '../domain/model/familyInvites'
import { FamilyKeyError, type FamilyKeyFailure } from '../domain/model/familyKeys'
import { checkOwner, codeOf, currentOwner, isCurrentOwner, type Owner } from './owner'
import type { JoinFamilyRequest } from './remote/dto'
import { familyApi } from './remote/familyApi'
import { toJoinFailure, toLockedFailure } from './remote/mappers'

/** How long one code is shown; the backend also takes the step before and after. */
const STEP_MS = 30_000

/**
 * Time-based invitations (backend `docs/encryption.md` §9.3, core lib `docs/core_crypto.md`). The
 * family key itself is left to `FamilyKeyRepository`.
 */
export class FamilyInviteRepositoryImpl implements FamilyInviteRepository {
  constructor(private readonly keys: FamilyKeyRepository) {}

  async createInvite(familyId: string, invite: NewInvite): Promise<FamilyInvitation> {
    const owner = currentOwner()
    // Both open the current key, which the QR names. A Secret Key that no longer opens it would cost
    // the invited person their invitation, so it is checked first.
    if (invite.secretKey === null) await this.keys.openFamilyKey(familyId)
    else await this.keys.checkSecretKey(familyId, invite.secretKey)
    checkOwner(owner)
    const key = familyKeyring.get(familyId)
    if (!key) throw new FamilyKeyError({ reason: 'keysChanged' })

    const created = await uangkuCrypto().createFamilyInvite(
      invite.familyName,
      invite.inviterName,
      invite.secretKey,
      key,
    )
    try {
      checkOwner(owner)
      const dto = (
        await familyApi.invite(familyId, {
          id: created.id,
          totp_seed: created.totpSeedBase64,
          unseal_key: created.unsealKeyBase64,
          sealed_preview: created.sealedPreview,
        })
      ).data
      return new OpenInvitation(owner, created, familyId, dto.expired_at_timestamp * 1000)
    } catch (error) {
      created.destroy()
      throw toLockedFailure(error)
    }
  }

  async readInvite(qrFrame: string): Promise<InvitePreview> {
    const qr = await parseQr(qrFrame)
    try {
      const dto = (await familyApi.invitePreview(qr.id)).data
      const names = await uangkuCrypto().openFamilyInvitePreview(qr, dto.sealed_preview)
      return {
        invitationId: qr.id,
        familyName: names.familyName,
        inviterName: names.inviterName,
        memberCount: dto.member_count,
        expiresAt: dto.expires_at,
        hasSecretKey: qr.hasSecretKey,
        familyKeyFingerprint: qr.familyKeyFingerprint ?? null,
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw new FamilyInviteError('gone')
      // The preview does not open with the key in the QR: one of the two was changed.
      if (codeOf(error)) throw new FamilyInviteError('notAnInvite')
      throw error
    } finally {
      qr.destroy()
    }
  }

  async joinWithQr(qrFrame: string): Promise<JoinedFamily> {
    const owner = currentOwner()
    const qr = await parseQr(qrFrame)
    try {
      return await this.join(owner, { invitation_id: qr.id, code: qr.code }, qr)
    } finally {
      qr.destroy()
    }
  }

  async joinWithCode(code: string): Promise<JoinedFamily> {
    const owner = currentOwner()
    const normalized = uangkuCrypto().normalizeFamilyInviteCode(code)
    // Not sent: a guess the server could only refuse would still count against the invitation.
    if (!normalized) throw new FamilyInviteError('codeInvalid')
    return this.join(owner, { code: normalized }, null)
  }

  private async join(
    owner: Owner,
    request: JoinFamilyRequest,
    qr: FamilyInviteQr | null,
  ): Promise<JoinedFamily> {
    checkOwner(owner)
    let dto
    try {
      dto = (await familyApi.join(request)).data
    } catch (error) {
      throw toJoinFailure(error)
    }

    // The user is a member from here on: a failure to open the key is part of the answer, not an
    // error, since joining again would be refused.
    const joined: JoinedFamily = {
      familyId: dto.family,
      role: dto.role,
      keyOpened: false,
      failure: null,
      hasSecretKey: dto.has_secret_key,
      secretKey: null,
      familyKeyFingerprint: qr?.familyKeyFingerprint ?? null,
    }
    try {
      if (qr?.hasSecretKey && dto.unseal_key) {
        joined.secretKey = await uangkuCrypto().openFamilyInviteSecret(qr, dto.unseal_key)
      }
      checkOwner(owner)
      if (joined.secretKey === null) {
        return { ...joined, failure: { reason: 'pending' } }
      }
      await this.keys.openFamilyKeyWithSecret(
        joined.familyId,
        joined.secretKey,
        joined.familyKeyFingerprint,
      )
      return { ...joined, keyOpened: true }
    } catch (error) {
      return { ...joined, failure: failureOf(error) }
    }
  }
}

function failureOf(error: unknown): FamilyKeyFailure | null {
  return error instanceof FamilyKeyError ? error.failure : null
}

async function parseQr(qrFrame: string): Promise<FamilyInviteQr> {
  try {
    return await uangkuCrypto().parseFamilyInviteQr(qrFrame)
  } catch (error) {
    if (codeOf(error)) throw new FamilyInviteError('notAnInvite')
    throw error
  }
}

/** The inviter's side: its keys stay in the library handle, in memory, until it is closed. */
class OpenInvitation implements FamilyInvitation {
  readonly id: string

  constructor(
    private readonly owner: Owner,
    private readonly invite: FamilyInvite,
    readonly familyId: string,
    readonly expiresAt: number,
  ) {
    this.id = invite.id
  }

  async current(at?: number): Promise<InviteCode> {
    const now = at ?? Date.now()
    this.checkOpen(now)
    const seconds = Math.floor(now / 1000)
    let code: string
    let qrFrame: string
    try {
      ;[code, qrFrame] = await Promise.all([
        uangkuCrypto().familyInviteCode(this.invite, seconds),
        uangkuCrypto().familyInviteQrFrame(this.invite, seconds),
      ])
    } catch (error) {
      this.checkOpen(now)
      throw error
    }
    // Closed, signed out or expired while they were made.
    this.checkOpen(at ?? Date.now())
    const validUntil = (Math.floor(now / STEP_MS) + 1) * STEP_MS
    return { code, qrFrame, validUntil: Math.min(validUntil, this.expiresAt) }
  }

  private checkOpen(now: number) {
    // A sign-out ends it here too: the QR would hand out the family of someone no longer signed in.
    if (now >= this.expiresAt || !isCurrentOwner(this.owner)) this.close()
    if (this.invite.isDestroyed) throw new FamilyInviteError('gone')
  }

  close() {
    if (!this.invite.isDestroyed) this.invite.destroy()
  }
}
