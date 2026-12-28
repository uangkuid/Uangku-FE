export const PIN_LENGTH = 6

/** How long the server keeps an emailed PIN code. */
export const PIN_CODE_TTL_SECONDS = 5 * 60

/** The code emailed to confirm turning the PIN on or off. */
export interface PinCode {
  /** Where the code went. */
  email: string
  /** Names the code, and goes back to the server with it. */
  uuid: string
}

export interface NewPin {
  pin: string
  /** The emailed code. */
  code: string
  uuid: string
}

/** What turning the PIN off takes. */
export interface PinRemoval {
  /** The account's PIN. */
  pin: string
  /** The emailed code. */
  code: string
  uuid: string
}

/** `alreadyEnabled`: the account had a PIN already (another device), so the new one was not saved. */
export type PinEnableResult = 'enabled' | 'alreadyEnabled'
