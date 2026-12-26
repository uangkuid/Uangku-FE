import { walletUseCases } from '@/features/wallet/di'
import { AuthRepositoryImpl } from './data/AuthRepositoryImpl'
import { OfflineVault } from './data/local/OfflineVault'
import { SecretKeyStorage } from './data/local/SecretKeyStorage'
import { RegistrationRepositoryImpl } from './data/RegistrationRepositoryImpl'
import {
  createAccountUseCase,
  discardRegistrationUseCase,
  finishRegistrationUseCase,
  prepareKeysUseCase,
  reserveEmailUseCase,
  sendCodeUseCase,
} from './domain/usecase/registration'
import {
  dropOfflineAccessUseCase,
  hasRememberedSecretKeyUseCase,
  isTrustedDeviceUseCase,
  offlineAccessUseCase,
  readIncomeDayUseCase,
  recordContactUseCase,
  restoreSessionUseCase,
  signOutUseCase,
  updateAvatarUseCase,
  updateIncomeDayUseCase,
  updateNameUseCase,
} from './domain/usecase/session'
import { signInUseCase } from './domain/usecase/signIn'

/**
 * The auth feature's composition root, like a hand-written Hilt module: it builds the repositories
 * and hands the presentation layer use cases bound to them. Tests mock this module to pass fakes.
 */
const offlineVault = new OfflineVault()
const authRepository = new AuthRepositoryImpl(offlineVault)
const secretKeyStorage = new SecretKeyStorage()
const registrationRepository = new RegistrationRepositoryImpl(offlineVault)

export const registrationUseCases = {
  reserveEmail: reserveEmailUseCase(registrationRepository),
  sendCode: sendCodeUseCase(registrationRepository),
  prepareKeys: prepareKeysUseCase(registrationRepository),
  createAccount: createAccountUseCase(registrationRepository, (name) =>
    walletUseCases.createWallet(name),
  ),
  discard: discardRegistrationUseCase(registrationRepository),
  finish: finishRegistrationUseCase(secretKeyStorage, registrationRepository),
}

export const authUseCases = {
  restoreSession: restoreSessionUseCase(authRepository),
  signIn: signInUseCase(authRepository, secretKeyStorage, offlineVault),
  signOut: signOutUseCase(authRepository),
  updateAvatar: updateAvatarUseCase(authRepository),
  updateName: updateNameUseCase(authRepository),
  readIncomeDay: readIncomeDayUseCase(authRepository),
  updateIncomeDay: updateIncomeDayUseCase(authRepository),
  hasRememberedSecretKey: hasRememberedSecretKeyUseCase(secretKeyStorage),
  isTrustedDevice: isTrustedDeviceUseCase(offlineVault),
  offlineAccess: offlineAccessUseCase(offlineVault),
  recordContact: recordContactUseCase(offlineVault),
  dropOfflineAccess: dropOfflineAccessUseCase(offlineVault),
}

export type AuthUseCases = typeof authUseCases
