import type { Passkey, PasskeyList } from './model/Passkey'
import type { PinCode } from './model/Pin'
import type { PasskeyPrompt } from './PasskeyRepository'

export type PasskeyCreation =
  | { kind: 'added'; passkey: Passkey }
  /** The device gives the key that opens the data only once the new passkey is used. */
  | {
      kind: 'useNeeded'
      /** Uses it, then saves it. Can be tried again. */
      finish(prompt?: PasskeyPrompt): Promise<Passkey>
      /** Tells the password manager, where that can be told, that it was not kept. */
      discard(): void
    }

/**
 * The passkeys of the signed-in account (`docs/api-contract.md` §4.13). Adding one needs the password
 * and an emailed code, removing one the code. Every method throws `AuthFailure`.
 */
export interface ManagePasskeyRepository {
  list(): Promise<PasskeyList>

  rename(id: string, name: string): Promise<Passkey>

  /**
   * The proof of the password that `requestAddCode` takes to the server, which checks it.
   * `secretKey` is needed when this tab was unlocked without it.
   */
  prove(password: string, secretKey: string | null): Promise<string>

  /** Emails the code for adding one, if the proof is right. Its predecessor stops working. */
  requestAddCode(proof: string): Promise<PinCode>

  /** Uses the code up. Resolves with the grant that lets `create` be tried for 5 minutes. */
  start(code: string, uuid: string): Promise<string>

  /** Gets ready for another `create`, whose dialog can then open right in the click. Never throws. */
  prepare(grant: string): Promise<void>

  /** Makes a passkey with the system's dialog, seals the account's keys for it and saves it. */
  create(grant: string, prompt?: PasskeyPrompt): Promise<PasskeyCreation>

  /** Emails the code for removing this one. */
  requestRemoveCode(id: string): Promise<PinCode>

  /** Also resolves when it was gone already. Devices that are signed in stay signed in. */
  remove(id: string, code: string, uuid: string): Promise<void>

  /**
   * Whether to offer a passkey now: the user has just signed in with the password or made the account,
   * has none yet, and was not asked before in this browser.
   */
  isOfferDue(): boolean

  /** `requestAddCode` with the password of the sign-in just made, which is not asked for again. */
  requestOfferedCode(): Promise<PinCode>

  /** The offer was answered: it is not made again in this browser. */
  finishOffer(): void

  /** Forgets the password's proof without an answer, e.g. when another screen opened. */
  dropOffer(): void
}
