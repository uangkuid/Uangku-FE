import { FamilyKeyRepositoryImpl } from './data/FamilyKeyRepositoryImpl'
import {
  abortRotationUseCase,
  confirmSafetyNumberUseCase,
  createFamilyUseCase,
  grantPendingMembersUseCase,
  memberSafetyNumberUseCase,
  openFamilyKeyUseCase,
  rotateFamilyKeyUseCase,
} from './domain/usecase/familyKeys'

/** The family feature's composition root. Tests mock this module to pass fakes. */
const familyKeyRepository = new FamilyKeyRepositoryImpl()

export const familyKeyUseCases = {
  createFamily: createFamilyUseCase(familyKeyRepository),
  openFamilyKey: openFamilyKeyUseCase(familyKeyRepository),
  memberSafetyNumber: memberSafetyNumberUseCase(familyKeyRepository),
  confirmSafetyNumber: confirmSafetyNumberUseCase(familyKeyRepository),
  grantPendingMembers: grantPendingMembersUseCase(familyKeyRepository),
  rotateFamilyKey: rotateFamilyKeyUseCase(familyKeyRepository),
  abortRotation: abortRotationUseCase(familyKeyRepository),
}

export type FamilyKeyUseCases = typeof familyKeyUseCases
