import type { ManagePasskeyRepository, PasskeyCreation } from '../ManagePasskeyRepository'
import type { Passkey, PasskeyList } from '../model/Passkey'
import type { PinCode } from '../model/Pin'
import type { PasskeyPrompt } from '../PasskeyRepository'
import { checkedSecretKey } from '../secretKey'

export function listPasskeysUseCase(passkeys: ManagePasskeyRepository) {
  return (): Promise<PasskeyList> => passkeys.list()
}

export function renamePasskeyUseCase(passkeys: ManagePasskeyRepository) {
  return (id: string, name: string): Promise<Passkey> => passkeys.rename(id, name)
}

/** `secretKey` as typed, or null when this tab has it. */
export function provePasswordUseCase(passkeys: ManagePasskeyRepository) {
  return async (password: string, secretKey: string | null): Promise<string> =>
    passkeys.prove(password, secretKey === null ? null : checkedSecretKey(secretKey))
}

export function requestAddPasskeyCodeUseCase(passkeys: ManagePasskeyRepository) {
  return (proof: string): Promise<PinCode> => passkeys.requestAddCode(proof)
}

export function startAddingPasskeyUseCase(passkeys: ManagePasskeyRepository) {
  return (code: string, uuid: string): Promise<string> => passkeys.start(code, uuid)
}

export function prepareAddingPasskeyUseCase(passkeys: ManagePasskeyRepository) {
  return (grant: string): Promise<void> => passkeys.prepare(grant)
}

export function createPasskeyUseCase(passkeys: ManagePasskeyRepository) {
  return (grant: string, prompt?: PasskeyPrompt): Promise<PasskeyCreation> =>
    passkeys.create(grant, prompt)
}

export function requestRemovePasskeyCodeUseCase(passkeys: ManagePasskeyRepository) {
  return (id: string): Promise<PinCode> => passkeys.requestRemoveCode(id)
}

export function removePasskeyUseCase(passkeys: ManagePasskeyRepository) {
  return (id: string, code: string, uuid: string): Promise<void> => passkeys.remove(id, code, uuid)
}
