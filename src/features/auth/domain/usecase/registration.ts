import type { SecretKeyRepository } from '../AuthRepository'
import type { NewAccount, RegistrationRepository } from '../RegistrationRepository'
import { normalizeEmail } from '../secretKey'

export const CODE_LENGTH = 6
/** How long the server accepts a code after sending it. */
export const CODE_TTL_SECONDS = 5 * 60
/** The wait before another code can be asked for; the server also rate limits. */
export const RESEND_COOLDOWN_SECONDS = 60

/**
 * The wallet every new account starts with, at a balance of 0. The server only ever sees it
 * encrypted. It is made once the account exists, because what the user seals is signed with their id.
 */
export const FIRST_WALLET = { name: 'Cash' } as const
/**
 * How long sign-up waits for the first wallet. A request that has not settled by then may still
 * finish in the background; the user goes on to their Emergency Kit either way.
 */
export const FIRST_WALLET_WAIT_MS = 10_000

export function reserveEmailUseCase(registration: RegistrationRepository) {
  return (email: string) => registration.reserveEmail(normalizeEmail(email))
}

export function sendCodeUseCase(registration: RegistrationRepository) {
  return (email: string) => registration.sendCode(normalizeEmail(email))
}

export function prepareKeysUseCase(registration: RegistrationRepository) {
  return (password: string) => registration.prepareKeys(password)
}

/**
 * Creates the account, then its first wallet. `createWallet` comes from the wallet feature (wired in
 * `di.ts`). The account exists once the first step succeeds, so a wallet that fails to be made does
 * not fail the sign-up, and one that takes too long does not hold it up (`FIRST_WALLET_WAIT_MS`):
 * the user can make one from the wallet list.
 */
export function createAccountUseCase(
  registration: RegistrationRepository,
  createWallet: (name: string) => Promise<unknown>,
) {
  return async (account: NewAccount) => {
    const user = await registration.createAccount({
      ...account,
      name: account.name.trim(),
      email: normalizeEmail(account.email),
    })
    // Not fatal, see above: a failure, now or after the wait, is swallowed here.
    const made = Promise.resolve()
      .then(() => createWallet(FIRST_WALLET.name))
      .catch(() => undefined)
    let timer: ReturnType<typeof setTimeout> | undefined
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, FIRST_WALLET_WAIT_MS)
    })
    await Promise.race([made, waited])
    clearTimeout(timer)
    return user
  }
}

export function discardRegistrationUseCase(registration: RegistrationRepository) {
  return () => registration.discard()
}

export interface FinishRegistrationInput {
  email: string
  secretKey: string
  /** Trust this device: keep the new Secret Key, and let it unlock without a connection. */
  remember: boolean
}

/** The last step, once the user has their Emergency Kit: keep the Secret Key here or not. */
export function finishRegistrationUseCase(
  secretKeys: SecretKeyRepository,
  registration: Pick<RegistrationRepository, 'trustDevice'>,
) {
  return async ({ email, secretKey, remember }: FinishRegistrationInput): Promise<void> => {
    const address = normalizeEmail(email)
    if (remember) await secretKeys.remember(address, secretKey)
    else await secretKeys.forget(address)
    registration.trustDevice(remember)
  }
}
