import { WalletRepositoryImpl } from './data/WalletRepositoryImpl'
import { getWalletsUseCase } from './domain/usecase/wallets'

/** The wallet feature's composition root. Tests mock this module to pass fakes. */
const walletRepository = new WalletRepositoryImpl()

export const walletUseCases = {
  getWallets: getWalletsUseCase(walletRepository),
}

export type WalletUseCases = typeof walletUseCases
