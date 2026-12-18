import { ApiError } from '@/core/network/ApiError'
import { normalizeSecretKey } from '@/features/auth/domain/secretKey'
import type { FamilyKeyRepository } from '../FamilyKeyRepository'
import { FamilyInviteError } from '../model/familyInvites'
import type { RotationOptions } from '../model/familyKeys'

/** What `POST /family` answers a user who has a family already (it has no error code). */
const ALREADY_HAS_FAMILY = 'Users cannot create more than one family.'

export function createFamilyUseCase(repository: FamilyKeyRepository) {
  return async (name: string) => {
    try {
      return await repository.createFamily(name.trim())
    } catch (error) {
      // The session may be stale: the family was made on another device, or a first try's answer was lost.
      if (
        error instanceof ApiError &&
        error.status === 400 &&
        error.message === ALREADY_HAS_FAMILY
      ) {
        throw new FamilyInviteError('alreadyInFamily')
      }
      throw error
    }
  }
}

export function openFamilyKeyUseCase(repository: FamilyKeyRepository) {
  return (familyId: string) => repository.openFamilyKey(familyId)
}

export function openFamilyKeyWithSecretUseCase(repository: FamilyKeyRepository) {
  return (familyId: string, secretKey: string, familyKeyFingerprint: string | null = null) =>
    repository.openFamilyKeyWithSecret(
      familyId,
      normalizeSecretKey(secretKey),
      familyKeyFingerprint,
    )
}

export function changeSecretKeyUseCase(repository: FamilyKeyRepository) {
  return (familyId: string) => repository.changeSecretKey(familyId)
}

export function memberSafetyNumberUseCase(repository: FamilyKeyRepository) {
  return (userId: string) => repository.memberSafetyNumber(userId)
}

export function ownSafetyNumberUseCase(repository: FamilyKeyRepository) {
  return () => repository.ownSafetyNumber()
}

export function confirmSafetyNumberUseCase(repository: FamilyKeyRepository) {
  return (userId: string, safetyNumber: string) =>
    repository.confirmSafetyNumber(userId, safetyNumber)
}

export function grantPendingMembersUseCase(repository: FamilyKeyRepository) {
  return (familyId: string) => repository.grantPendingMembers(familyId)
}

export function rotateFamilyKeyUseCase(repository: FamilyKeyRepository) {
  /** `memberIds` are the other members who keep the key; this user is always kept. */
  return (familyId: string, memberIds: string[], options?: RotationOptions) =>
    repository.rotateFamilyKey(familyId, [...new Set(memberIds)], options)
}

export function abortRotationUseCase(repository: FamilyKeyRepository) {
  return (familyId: string) => repository.abortRotation(familyId)
}
