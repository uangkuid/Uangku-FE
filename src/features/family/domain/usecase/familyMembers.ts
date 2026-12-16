import type { FamilyMemberRepository } from '../FamilyMemberRepository'

export function getFamilyUseCase(repository: FamilyMemberRepository) {
  return (familyId: string) => repository.getFamily(familyId)
}

export function getMembersUseCase(repository: FamilyMemberRepository) {
  return (familyId: string) => repository.getMembers(familyId)
}

export function setDisplayNameUseCase(repository: FamilyMemberRepository) {
  return (familyId: string, name: string) => repository.setDisplayName(familyId, name.trim())
}

export function refreshOwnNameUseCase(repository: FamilyMemberRepository) {
  return (familyId: string) => repository.refreshOwnName(familyId)
}
