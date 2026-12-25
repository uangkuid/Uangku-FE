import type { UserWallet } from './model/UserWallet'
import type { WalletBalance } from './model/WalletBalance'
import type { WalletDeletion } from './model/WalletDeletion'
import type { WalletMember } from './model/WalletMember'

export interface WalletRepository {
  /** The user's personal wallets, opened, in no particular order. */
  getWallets(): Promise<UserWallet[]>

  /** The wallets of the user's family that this user was added to, opened with the family key. */
  getFamilyWallets(familyId: string): Promise<UserWallet[]>

  /**
   * A new wallet with a balance of 0, as the backend made it (its id is the backend's). With
   * `familyId` it is the family's (admins only), and only its maker can open it until others are added.
   */
  createWallet(name: string, familyId?: string): Promise<UserWallet>

  renameWallet(id: string, name: string): Promise<void>

  /** A sleeping wallet is `inactive` on the backend. */
  setWalletSleeping(id: string, sleeping: boolean): Promise<void>

  /**
   * Asks our staff to delete a sleeping wallet without transactions. Waking it takes the request
   * back.
   */
  requestWalletDeletion(id: string): Promise<void>

  /** Null when the backend no longer lists the wallet: it was deleted. */
  getWalletDeletion(id: string, familyId?: string): Promise<WalletDeletion | null>

  /** Reads a wallet's balance again; fails when it does not open. */
  readBalance(id: string, familyId?: string): Promise<WalletBalance>

  /** A transaction stored the snapshot with this number: an older one no longer opens. */
  balanceStored(id: string, revision: number): void

  /** Who may use the wallet. */
  getMembers(walletId: string): Promise<WalletMember[]>

  /** Gives a member of the wallet's family access to it (wallet admins only). */
  addMember(walletId: string, userId: string): Promise<void>

  /** Takes someone off a wallet. Wallet admins only. */
  removeMember(walletId: string, userId: string): Promise<void>
}
