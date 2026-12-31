import type { ManagePasskeyRepository } from '../ManagePasskeyRepository'
import type { PinCode } from '../model/Pin'

/** Whether to offer a passkey, right after a sign-in with the password or a sign-up. */
export function isPasskeyOfferDueUseCase(passkeys: ManagePasskeyRepository) {
  return (): boolean => passkeys.isOfferDue()
}

/** Emails the code for the offered passkey. The password was typed just now. */
export function requestOfferedPasskeyCodeUseCase(passkeys: ManagePasskeyRepository) {
  return (): Promise<PinCode> => passkeys.requestOfferedCode()
}

export function finishPasskeyOfferUseCase(passkeys: ManagePasskeyRepository) {
  return (): void => passkeys.finishOffer()
}

export function dropPasskeyOfferUseCase(passkeys: ManagePasskeyRepository) {
  return (): void => passkeys.dropOffer()
}
