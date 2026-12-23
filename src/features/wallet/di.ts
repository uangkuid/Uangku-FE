import { familyKeyUseCases } from '@/features/family/di'
import { WalletRepositoryImpl } from './data/WalletRepositoryImpl'
import {
  addWalletMemberUseCase,
  removeWalletMemberUseCase,
  createWalletUseCase,
  getFamilyWalletsUseCase,
  getWalletMembersUseCase,
  getWalletsUseCase,
  renameWalletUseCase,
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
}

export type WalletUseCases = typeof walletUseCases
