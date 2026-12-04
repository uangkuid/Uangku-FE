import type { UserWallet } from './model/UserWallet'

export interface WalletRepository {
  /** The user's personal wallets, opened, in no particular order. */
  getWallets(): Promise<UserWallet[]>

  /** A new personal wallet with a balance of 0, as the backend made it (its id is the backend's). */
  createWallet(name: string): Promise<UserWallet>

  renameWallet(id: string, name: string): Promise<void>

  /** A sleeping wallet is `inactive` on the backend. */
  setWalletSleeping(id: string, sleeping: boolean): Promise<void>
}
