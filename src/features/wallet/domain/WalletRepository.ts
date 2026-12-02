import type { UserWallet } from './model/UserWallet'

export interface WalletRepository {
  /** The user's personal wallets, opened, in no particular order. */
  getWallets(): Promise<UserWallet[]>
}
