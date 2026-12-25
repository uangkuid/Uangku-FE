import type { UserWallet } from '../model/UserWallet'
import type { WalletRepository } from '../WalletRepository'
import type { WalletMember } from '../model/WalletMember'
import type { WalletDeletion } from '../model/WalletDeletion'

/**
 * The user's wallets, oldest first, so that the first one made (the "Cash" of sign-up) leads. The
 * backend lists them in no fixed order, and a wallet's place picks its colors.
 */
export function getWalletsUseCase(repository: WalletRepository) {
  return async (): Promise<UserWallet[]> => oldestFirst(await repository.getWallets())
}

export function getFamilyWalletsUseCase(repository: WalletRepository) {
  return async (familyId: string): Promise<UserWallet[]> =>
    oldestFirst(await repository.getFamilyWallets(familyId))
}

function oldestFirst(wallets: UserWallet[]): UserWallet[] {
  return wallets.sort(
    (a, b) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
}

export function getWalletMembersUseCase(repository: WalletRepository) {
  return (walletId: string): Promise<WalletMember[]> => repository.getMembers(walletId)
}

export function addWalletMemberUseCase(repository: WalletRepository) {
  return (walletId: string, userId: string): Promise<void> => repository.addMember(walletId, userId)
}

export function createWalletUseCase(repository: WalletRepository) {
  return (name: string, familyId?: string): Promise<UserWallet> =>
    familyId === undefined
      ? repository.createWallet(name.trim())
      : repository.createWallet(name.trim(), familyId)
}

export function renameWalletUseCase(repository: WalletRepository) {
  return (id: string, name: string): Promise<void> => repository.renameWallet(id, name.trim())
}

export function setWalletSleepingUseCase(repository: WalletRepository) {
  return (id: string, sleeping: boolean): Promise<void> =>
    repository.setWalletSleeping(id, sleeping)
}

export function requestWalletDeletionUseCase(repository: WalletRepository) {
  return (id: string): Promise<void> => repository.requestWalletDeletion(id)
}

export function getWalletDeletionUseCase(repository: WalletRepository) {
  return (id: string, familyId?: string): Promise<WalletDeletion | null> =>
    familyId === undefined
      ? repository.getWalletDeletion(id)
      : repository.getWalletDeletion(id, familyId)
}

/** The wallet's balance as the backend has it now. */
export function readBalanceUseCase(repository: WalletRepository) {
  return async (id: string): Promise<number> => (await repository.readBalance(id)).amount
}

export function removeWalletMemberUseCase(repository: WalletRepository) {
  return (walletId: string, userId: string): Promise<void> =>
    repository.removeMember(walletId, userId)
}
