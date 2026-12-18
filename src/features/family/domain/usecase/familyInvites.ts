import { normalizeSecretKey } from '@/features/auth/domain/secretKey'
import type { FamilyInviteRepository } from '../FamilyInviteRepository'
import type { NewInvite } from '../model/familyInvites'

export function createInviteUseCase(repository: FamilyInviteRepository) {
  return (familyId: string, invite: NewInvite) =>
    repository.createInvite(familyId, {
      familyName: invite.familyName.trim(),
      inviterName: invite.inviterName.trim(),
      secretKey: invite.secretKey === null ? null : normalizeSecretKey(invite.secretKey),
    })
}

export function readInviteUseCase(repository: FamilyInviteRepository) {
  return (qrFrame: string) => repository.readInvite(qrFrame)
}

export function joinWithQrUseCase(repository: FamilyInviteRepository) {
  return (qrFrame: string) => repository.joinWithQr(qrFrame)
}

export function joinWithCodeUseCase(repository: FamilyInviteRepository) {
  return (code: string) => repository.joinWithCode(code)
}
