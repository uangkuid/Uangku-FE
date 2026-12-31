import { walletUseCases } from '@/features/wallet/di'
import { AuthRepositoryImpl } from './data/AuthRepositoryImpl'
import { DeviceSessionRepositoryImpl } from './data/DeviceSessionRepositoryImpl'
import { OfflineVault } from './data/local/OfflineVault'
import { ManagePasskeyRepositoryImpl } from './data/ManagePasskeyRepositoryImpl'
import { PasskeyRepositoryImpl } from './data/PasskeyRepositoryImpl'
import { PasswordRepositoryImpl } from './data/PasswordRepositoryImpl'
import { PinRepositoryImpl } from './data/PinRepositoryImpl'
import { PinUnlockRepositoryImpl } from './data/PinUnlockRepositoryImpl'
import { RememberedAccountStorage } from './data/local/RememberedAccountStorage'
import { SecretKeyStorage } from './data/local/SecretKeyStorage'
import { RegistrationRepositoryImpl } from './data/RegistrationRepositoryImpl'
import {
  listDevicesUseCase,
  signOutDeviceUseCase,
  signOutOtherDevicesUseCase,
} from './domain/usecase/devices'
import {
  createPasskeyUseCase,
  listPasskeysUseCase,
  prepareAddingPasskeyUseCase,
  provePasswordUseCase,
  removePasskeyUseCase,
  renamePasskeyUseCase,
  requestAddPasskeyCodeUseCase,
  requestRemovePasskeyCodeUseCase,
  startAddingPasskeyUseCase,
} from './domain/usecase/managePasskeys'
import {
  canUnlockWithPasskeyUseCase,
  isPasskeySupportedUseCase,
  preparePasskeyUseCase,
  signInWithPasskeyUseCase,
  unlockWithPasskeyUseCase,
} from './domain/usecase/passkey'
import {
  dropPasskeyOfferUseCase,
  finishPasskeyOfferUseCase,
  isPasskeyOfferDueUseCase,
  requestOfferedPasskeyCodeUseCase,
} from './domain/usecase/passkeyOffer'
import {
  canUnlockWithPinUseCase,
  declinePinUnlockUseCase,
  disablePinUseCase,
  enablePinUseCase,
  enrolPinUnlockUseCase,
  requestPinCodeUseCase,
  shouldOfferPinUnlockUseCase,
  unlockWithPinUseCase,
} from './domain/usecase/pin'
import {
  changePasswordUseCase,
  changeSecretKeyUseCase,
  checkPasswordUseCase,
  createSecretKeyUseCase,
  requestPasswordCodeUseCase,
} from './domain/usecase/password'
import {
  forgetAccountUseCase,
  rememberAccountUseCase,
  rememberedAccountUseCase,
} from './domain/usecase/rememberedAccount'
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
  offlineAccessUseCase,
  readIncomeDayUseCase,
  recordContactUseCase,
  restoreSessionUseCase,
  savedKeyOfflineUseUseCase,
  secretKeyUseCase,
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
const pinRepository = new PinRepositoryImpl(offlineVault)
const secretKeyStorage = new SecretKeyStorage()
const pinUnlockRepository = new PinUnlockRepositoryImpl(secretKeyStorage)
const registrationRepository = new RegistrationRepositoryImpl(offlineVault)
const passwordRepository = new PasswordRepositoryImpl(offlineVault, secretKeyStorage)
const passkeyRepository = new PasskeyRepositoryImpl(offlineVault)
const managePasskeyRepository = new ManagePasskeyRepositoryImpl()
const deviceSessionRepository = new DeviceSessionRepositoryImpl()
const rememberedAccounts = new RememberedAccountStorage()

export const pinUseCases = {
  requestCode: requestPinCodeUseCase(pinRepository),
  enable: enablePinUseCase(pinRepository, pinUnlockRepository),
  disable: disablePinUseCase(pinRepository, pinUnlockRepository),
  canUnlock: canUnlockWithPinUseCase(pinUnlockRepository),
  unlock: unlockWithPinUseCase(pinUnlockRepository),
  shouldOfferUnlock: shouldOfferPinUnlockUseCase(pinUnlockRepository),
  enrolUnlock: enrolPinUnlockUseCase(pinUnlockRepository),
  declineUnlock: declinePinUnlockUseCase(pinUnlockRepository),
}

export const passkeyUseCases = {
  isSupported: isPasskeySupportedUseCase(passkeyRepository),
  canUnlock: canUnlockWithPasskeyUseCase(passkeyRepository),
  prepare: preparePasskeyUseCase(passkeyRepository),
  signIn: signInWithPasskeyUseCase(passkeyRepository),
  unlock: unlockWithPasskeyUseCase(passkeyRepository),
}

export const managePasskeyUseCases = {
  list: listPasskeysUseCase(managePasskeyRepository),
  rename: renamePasskeyUseCase(managePasskeyRepository),
  prove: provePasswordUseCase(managePasskeyRepository),
  requestAddCode: requestAddPasskeyCodeUseCase(managePasskeyRepository),
  start: startAddingPasskeyUseCase(managePasskeyRepository),
  prepare: prepareAddingPasskeyUseCase(managePasskeyRepository),
  create: createPasskeyUseCase(managePasskeyRepository),
  requestRemoveCode: requestRemovePasskeyCodeUseCase(managePasskeyRepository),
  remove: removePasskeyUseCase(managePasskeyRepository),
}

export const passkeyOfferUseCases = {
  isDue: isPasskeyOfferDueUseCase(managePasskeyRepository),
  requestCode: requestOfferedPasskeyCodeUseCase(managePasskeyRepository),
  finish: finishPasskeyOfferUseCase(managePasskeyRepository),
  drop: dropPasskeyOfferUseCase(managePasskeyRepository),
}

export const deviceUseCases = {
  list: listDevicesUseCase(deviceSessionRepository),
  signOut: signOutDeviceUseCase(deviceSessionRepository),
  signOutOthers: signOutOtherDevicesUseCase(deviceSessionRepository),
}

export const passwordUseCases = {
  check: checkPasswordUseCase(passwordRepository, pinUnlockRepository),
  requestCode: requestPasswordCodeUseCase(passwordRepository),
  change: changePasswordUseCase(passwordRepository, pinUnlockRepository),
  createSecretKey: createSecretKeyUseCase(passwordRepository),
  changeSecretKey: changeSecretKeyUseCase(passwordRepository, pinUnlockRepository),
}

export const registrationUseCases = {
  reserveEmail: reserveEmailUseCase(registrationRepository),
  sendCode: sendCodeUseCase(registrationRepository),
  prepareKeys: prepareKeysUseCase(registrationRepository),
  createAccount: createAccountUseCase(registrationRepository, (name) =>
    walletUseCases.createWallet(name),
  ),
  discard: discardRegistrationUseCase(registrationRepository),
  finish: finishRegistrationUseCase(secretKeyStorage),
}

export const authUseCases = {
  restoreSession: restoreSessionUseCase(authRepository),
  signIn: signInUseCase(authRepository, secretKeyStorage, pinUnlockRepository),
  signOut: signOutUseCase(authRepository, pinUnlockRepository),
  secretKey: secretKeyUseCase(authRepository),
  updateAvatar: updateAvatarUseCase(authRepository),
  updateName: updateNameUseCase(authRepository),
  readIncomeDay: readIncomeDayUseCase(authRepository),
  updateIncomeDay: updateIncomeDayUseCase(authRepository),
  hasRememberedSecretKey: hasRememberedSecretKeyUseCase(secretKeyStorage),
  savedKeyOfflineUse: savedKeyOfflineUseUseCase(secretKeyStorage),
  offlineAccess: offlineAccessUseCase(offlineVault),
  recordContact: recordContactUseCase(offlineVault),
  dropOfflineAccess: dropOfflineAccessUseCase(offlineVault),
  rememberedAccount: rememberedAccountUseCase(rememberedAccounts),
  rememberAccount: rememberAccountUseCase(rememberedAccounts),
  forgetAccount: forgetAccountUseCase(
    rememberedAccounts,
    secretKeyStorage,
    pinUnlockRepository,
    offlineVault,
  ),
}

export type AuthUseCases = typeof authUseCases
