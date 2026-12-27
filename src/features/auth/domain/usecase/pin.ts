import type { NewPin, PinCode, PinEnableResult } from '../model/Pin'
import type { PinRepository } from '../PinRepository'

/** Emails the code that confirms a new PIN. */
export function requestPinCodeUseCase(pins: PinRepository) {
  return (): Promise<PinCode> => pins.requestCode()
}

/** Turns the PIN on. */
export function enablePinUseCase(pins: PinRepository) {
  return (pin: NewPin): Promise<PinEnableResult> => pins.enable(pin)
}
