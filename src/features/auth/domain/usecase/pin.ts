import type { User } from '@/core/model'
import type { NewPin, PinCode, PinEnableResult, PinRemoval } from '../model/Pin'
import type { PinRepository } from '../PinRepository'
import type { PinUnlockRepository } from '../PinUnlockRepository'

/** Emails the code that confirms turning the PIN on or off. */
export function requestPinCodeUseCase(pins: PinRepository) {
  return (): Promise<PinCode> => pins.requestCode()
}

/**
 * Turns the PIN on, and lets this device unlock with it if it may. That part is best effort: the PIN
 * is on either way, and the next sign-in with the password offers it again.
 */
export function enablePinUseCase(pins: PinRepository, pinUnlock: PinUnlockRepository) {
  return async (pin: NewPin): Promise<PinEnableResult> => {
    const result = await pins.enable(pin)
    if (result === 'enabled' && pinUnlock.canEnrol()) {
      await pinUnlock.enrol(pin.pin).catch(() => undefined)
    }
    return result
  }
}

/** Turns the PIN off, and forgets that this device could unlock with it. */
export function disablePinUseCase(pins: PinRepository, pinUnlock: PinUnlockRepository) {
  return async (removal: PinRemoval): Promise<void> => {
    const forget = pinUnlock.prepareForget()
    await pins.disable(removal)
    await forget()
  }
}

/** Whether the locked session can be unlocked with the PIN on this device. */
export function canUnlockWithPinUseCase(pinUnlock: PinUnlockRepository) {
  return (): boolean => pinUnlock.canUnlock()
}

/** Unlocks the locked session with the PIN instead of the password. */
export function unlockWithPinUseCase(pinUnlock: PinUnlockRepository) {
  return (pin: string): Promise<User> => pinUnlock.unlock(pin)
}

/**
 * Whether to offer unlocking with the PIN. Ask only right after a sign-in with the password: the
 * server cannot tell, and an enrolment has to end so that nobody forgets their password.
 */
export function shouldOfferPinUnlockUseCase(pinUnlock: PinUnlockRepository) {
  return (): boolean =>
    pinUnlock.canEnrol() && !pinUnlock.isEnrolled() && !pinUnlock.isOfferDeclined()
}

/** Lets this device unlock with the account's PIN. */
export function enrolPinUnlockUseCase(pinUnlock: PinUnlockRepository) {
  return (pin: string): Promise<void> => pinUnlock.enrol(pin)
}

/** The user said "Not now". */
export function declinePinUnlockUseCase(pinUnlock: PinUnlockRepository) {
  return (): void => pinUnlock.declineOffer()
}
