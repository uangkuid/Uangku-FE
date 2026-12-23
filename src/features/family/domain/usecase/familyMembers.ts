import type { FamilyMemberRepository } from '../FamilyMemberRepository'

export function getFamilyUseCase(repository: FamilyMemberRepository) {
  return (familyId: string) => repository.getFamily(familyId)
}

export function getMembersUseCase(repository: FamilyMemberRepository) {
  return (familyId: string) => repository.getMembers(familyId)
}

export function renameFamilyUseCase(repository: FamilyMemberRepository) {
  return (familyId: string, name: string) => repository.renameFamily(familyId, name.trim())
}

export function leaveFamilyUseCase(repository: FamilyMemberRepository) {
  return (familyId: string) => repository.leaveFamily(familyId)
}

export function removeMemberUseCase(repository: FamilyMemberRepository) {
  return (familyId: string, userId: string) => repository.removeMember(familyId, userId)
}

export function setAdminUseCase(repository: FamilyMemberRepository) {
  return (familyId: string, userId: string, admin: boolean) =>
    repository.setAdmin(familyId, userId, admin)
}

export function setDisplayNameUseCase(repository: FamilyMemberRepository) {
  return (familyId: string, name: string) => repository.setDisplayName(familyId, name.trim())
}

export function refreshOwnNameUseCase(repository: FamilyMemberRepository) {
  return (familyId: string) => repository.refreshOwnName(familyId)
}
