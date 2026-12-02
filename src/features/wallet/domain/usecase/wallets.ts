import type { UserWallet } from '../model/UserWallet'
import type { WalletRepository } from '../WalletRepository'

/**
 * The user's wallets, oldest first, so that the first one made (the "Cash" of sign-up) leads. The
 * backend lists them in no fixed order, and a wallet's place picks its colors.
 */
export function getWalletsUseCase(repository: WalletRepository) {
  return async (): Promise<UserWallet[]> => {
    const wallets = await repository.getWallets()
    return wallets.sort(
      (a, b) =>
        Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
  }
}
