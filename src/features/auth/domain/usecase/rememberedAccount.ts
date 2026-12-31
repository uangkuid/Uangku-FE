import type { User } from '@/core/model'
import type { SecretKeyRepository } from '../AuthRepository'
import type { OfflineAccessRepository } from '../OfflineAccessRepository'
import type { PinUnlockRepository } from '../PinUnlockRepository'
import type { RememberedAccount, RememberedAccountRepository } from '../RememberedAccountRepository'

export function rememberedAccountUseCase(accounts: RememberedAccountRepository) {
  return (): RememberedAccount | null => accounts.find()
}

/** Keeps the account of the session that is open, for the next sign-in. */
export function rememberAccountUseCase(accounts: RememberedAccountRepository) {
  return ({ id, name, email }: User): void => accounts.keep({ userId: id, name, email })
}

/**
 * Takes the remembered account off this device, with what would still open it here: its saved Secret
 * Key, its PIN enrolment and what was kept to unlock without a connection. The account and its data
 * stay on the server.
 *
 * `userId` is the account the user agreed to remove: once another tab has signed in to a different
 * one, nothing is removed.
 */
export function forgetAccountUseCase(
  accounts: RememberedAccountRepository,
  secretKeys: Pick<SecretKeyRepository, 'forget'>,
  pinUnlock: Pick<PinUnlockRepository, 'dropUntrusted'>,
  offline: Pick<OfflineAccessRepository, 'drop'>,
) {
  return async (userId: string): Promise<void> => {
    const account = accounts.find()
    if (account?.userId !== userId) return
    await secretKeys.forget(account.email)
    // An enrolment goes with its saved key.
    await pinUnlock.dropUntrusted()
    offline.drop(userId)
    // Another tab may have signed in meanwhile: its account stays.
    if (accounts.find()?.userId === userId) accounts.drop()
  }
}
