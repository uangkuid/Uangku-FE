import { FamilyInviteRepositoryImpl } from './data/FamilyInviteRepositoryImpl'
import { FamilyKeyRepositoryImpl } from './data/FamilyKeyRepositoryImpl'
import { FamilyMemberRepositoryImpl } from './data/FamilyMemberRepositoryImpl'
import {
  createInviteUseCase,
  joinWithCodeUseCase,
  joinWithQrUseCase,
  readInviteUseCase,
} from './domain/usecase/familyInvites'
import {
  abortRotationUseCase,
  changeSecretKeyUseCase,
  confirmSafetyNumberUseCase,
  createFamilyUseCase,
  grantPendingMembersUseCase,
  memberSafetyNumberUseCase,
  ownSafetyNumberUseCase,
  openFamilyKeyUseCase,
  openFamilyKeyWithSecretUseCase,
  rotateFamilyKeyUseCase,
} from './domain/usecase/familyKeys'
import {
  getFamilyUseCase,
  getMembersUseCase,
  leaveFamilyUseCase,
  removeMemberUseCase,
  renameFamilyUseCase,
  setAdminUseCase,
  refreshOwnNameUseCase,
  setDisplayNameUseCase,
} from './domain/usecase/familyMembers'

/** The family feature's composition root. Tests mock this module to pass fakes. */
const familyKeyRepository = new FamilyKeyRepositoryImpl()
const familyInviteRepository = new FamilyInviteRepositoryImpl(familyKeyRepository)
const familyMemberRepository = new FamilyMemberRepositoryImpl(familyKeyRepository)

export const familyKeyUseCases = {
  createFamily: createFamilyUseCase(familyKeyRepository),
  openFamilyKey: openFamilyKeyUseCase(familyKeyRepository),
  openFamilyKeyWithSecret: openFamilyKeyWithSecretUseCase(familyKeyRepository),
  changeSecretKey: changeSecretKeyUseCase(familyKeyRepository),
  memberSafetyNumber: memberSafetyNumberUseCase(familyKeyRepository),
  ownSafetyNumber: ownSafetyNumberUseCase(familyKeyRepository),
  confirmSafetyNumber: confirmSafetyNumberUseCase(familyKeyRepository),
  grantPendingMembers: grantPendingMembersUseCase(familyKeyRepository),
  rotateFamilyKey: rotateFamilyKeyUseCase(familyKeyRepository),
  abortRotation: abortRotationUseCase(familyKeyRepository),
}

export const familyInviteUseCases = {
  createInvite: createInviteUseCase(familyInviteRepository),
  readInvite: readInviteUseCase(familyInviteRepository),
  joinWithQr: joinWithQrUseCase(familyInviteRepository),
  joinWithCode: joinWithCodeUseCase(familyInviteRepository),
}

export const familyMemberUseCases = {
  getFamily: getFamilyUseCase(familyMemberRepository),
  getMembers: getMembersUseCase(familyMemberRepository),
  setDisplayName: setDisplayNameUseCase(familyMemberRepository),
  refreshOwnName: refreshOwnNameUseCase(familyMemberRepository),
  renameFamily: renameFamilyUseCase(familyMemberRepository),
  leaveFamily: leaveFamilyUseCase(familyMemberRepository),
  removeMember: removeMemberUseCase(familyMemberRepository),
  setAdmin: setAdminUseCase(familyMemberRepository),
}

export type FamilyKeyUseCases = typeof familyKeyUseCases
export type FamilyInviteUseCases = typeof familyInviteUseCases
export type FamilyMemberUseCases = typeof familyMemberUseCases
