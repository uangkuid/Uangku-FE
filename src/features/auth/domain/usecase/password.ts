import type { PasswordRepository } from '../PasswordRepository'
import type { PasswordChange, SecretKeyChange } from '../model/Password'
import type { PinCode } from '../model/Pin'
import type { PinUnlockRepository } from '../PinUnlockRepository'
import { checkedSecretKey } from '../secretKey'

const checked = (secretKey?: string | null) =>
  secretKey == null ? null : checkedSecretKey(secretKey)

/** Null means that an earlier change had been made: it ends as `changePasswordUseCase` does. */
export function checkPasswordUseCase(
  passwords: PasswordRepository,
  pinUnlock: Pick<PinUnlockRepository, 'prepareForget'>,
) {
  return async (password: string, secretKey?: string | null): Promise<string | null> => {
    const key = checked(secretKey)
    const forget = pinUnlock.prepareForget()
    const proof = await passwords.check(password, key)
    if (proof === null) await forget()
    return proof
  }
}

export function requestPasswordCodeUseCase(passwords: PasswordRepository) {
  return (): Promise<PinCode> => passwords.requestCode()
}

/**
 * Changes the password. The server drops every device's unlock with the PIN along with it, and what
 * this one keeps opens the old keys only, so it is forgotten.
 */
export function changePasswordUseCase(
  passwords: PasswordRepository,
  pinUnlock: Pick<PinUnlockRepository, 'prepareForget'>,
) {
  return async (change: PasswordChange): Promise<void> => {
    // Asked while the session still says whose enrolment it is.
    const forget = pinUnlock.prepareForget()
    await passwords.change({ ...change, secretKey: checked(change.secretKey) })
    await forget()
  }
}

export function createSecretKeyUseCase(passwords: PasswordRepository) {
  return (): Promise<string> => passwords.createSecretKey()
}

/** Like `changePasswordUseCase`: the server drops the unlock with the PIN along with it. */
export function changeSecretKeyUseCase(
  passwords: PasswordRepository,
  pinUnlock: Pick<PinUnlockRepository, 'prepareForget'>,
) {
  return async (change: SecretKeyChange): Promise<void> => {
    const forget = pinUnlock.prepareForget()
    await passwords.changeSecretKey({ ...change, secretKey: checked(change.secretKey) })
    await forget()
  }
}
