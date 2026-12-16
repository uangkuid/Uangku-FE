import { normalizeSecretKey } from '@/features/auth/domain/secretKey'
import type { FamilyKeyRepository } from '../FamilyKeyRepository'
import type { RotationOptions } from '../model/familyKeys'

export function createFamilyUseCase(repository: FamilyKeyRepository) {
  return (name: string) => repository.createFamily(name.trim())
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
