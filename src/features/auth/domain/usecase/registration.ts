import type { SecretKeyRepository } from '../AuthRepository'
import type { NewAccount, RegistrationRepository } from '../RegistrationRepository'
import { normalizeEmail } from '../secretKey'

export const CODE_LENGTH = 6
/** How long the server accepts a code after sending it. */
export const CODE_TTL_SECONDS = 5 * 60
/** The wait before another code can be asked for; the server also rate limits. */
export const RESEND_COOLDOWN_SECONDS = 60

/**
 * The wallet every new account starts with. The server only ever sees both values encrypted; the
 * balance is a whole number of rupiah as text (`docs/api-contract.md` §3.3).
 */
export const FIRST_WALLET = { name: 'Cash', openingBalance: '0' } as const

export function reserveEmailUseCase(registration: RegistrationRepository) {
  return (email: string) => registration.reserveEmail(normalizeEmail(email))
}

export function sendCodeUseCase(registration: RegistrationRepository) {
  return (email: string) => registration.sendCode(normalizeEmail(email))
}

export function prepareKeysUseCase(registration: RegistrationRepository) {
  return (password: string) => registration.prepareKeys(password)
}

export function createAccountUseCase(registration: RegistrationRepository) {
  return (account: NewAccount) =>
    registration.createAccount({
      ...account,
      name: account.name.trim(),
      email: normalizeEmail(account.email),
    })
}

export function discardRegistrationUseCase(registration: RegistrationRepository) {
  return () => registration.discard()
}

export interface FinishRegistrationInput {
  email: string
  secretKey: string
  /** Keep the new Secret Key on this device. */
  remember: boolean
}

/** The last step, once the user has their Emergency Kit: keep the Secret Key here or not. */
export function finishRegistrationUseCase(secretKeys: SecretKeyRepository) {
  return async ({ email, secretKey, remember }: FinishRegistrationInput): Promise<void> => {
    const address = normalizeEmail(email)
    if (remember) await secretKeys.remember(address, secretKey)
    else await secretKeys.forget(address)
  }
}
