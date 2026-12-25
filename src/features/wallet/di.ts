import { familyKeyUseCases } from '@/features/family/di'
import { WalletRepositoryImpl } from './data/WalletRepositoryImpl'
import {
  addWalletMemberUseCase,
  removeWalletMemberUseCase,
  createWalletUseCase,
  getFamilyWalletsUseCase,
  getWalletDeletionUseCase,
  getWalletMembersUseCase,
  getWalletsUseCase,
  readBalanceUseCase,
  renameWalletUseCase,
  requestWalletDeletionUseCase,
  setWalletSleepingUseCase,
} from './domain/usecase/wallets'

/** The wallet feature's composition root. Tests mock this module to pass fakes. */
const walletRepository = new WalletRepositoryImpl((familyId) =>
  familyKeyUseCases.openFamilyKey(familyId),
)

export const walletUseCases = {
  getWallets: getWalletsUseCase(walletRepository),
  getFamilyWallets: getFamilyWalletsUseCase(walletRepository),
  createWallet: createWalletUseCase(walletRepository),
  getMembers: getWalletMembersUseCase(walletRepository),
  removeMember: removeWalletMemberUseCase(walletRepository),
  addMember: addWalletMemberUseCase(walletRepository),
  renameWallet: renameWalletUseCase(walletRepository),
  setWalletSleeping: setWalletSleepingUseCase(walletRepository),
  readBalance: readBalanceUseCase(walletRepository),
  requestWalletDeletion: requestWalletDeletionUseCase(walletRepository),
  getWalletDeletion: getWalletDeletionUseCase(walletRepository),
}

/** What the transaction feature needs to keep a wallet's balance right. */
export const walletBalances = {
  read: (walletId: string, familyId?: string) => walletRepository.readBalance(walletId, familyId),
  stored: (walletId: string, revision: number) =>
    walletRepository.balanceStored(walletId, revision),
}

export type WalletUseCases = typeof walletUseCases
