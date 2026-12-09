import { WalletRepositoryImpl } from './data/WalletRepositoryImpl'
import {
  createWalletUseCase,
  getWalletsUseCase,
  renameWalletUseCase,
  setWalletSleepingUseCase,
} from './domain/usecase/wallets'

/** The wallet feature's composition root. Tests mock this module to pass fakes. */
const walletRepository = new WalletRepositoryImpl()

export const walletUseCases = {
  getWallets: getWalletsUseCase(walletRepository),
  createWallet: createWalletUseCase(walletRepository),
  renameWallet: renameWalletUseCase(walletRepository),
  setWalletSleeping: setWalletSleepingUseCase(walletRepository),
}

export type WalletUseCases = typeof walletUseCases
