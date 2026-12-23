import { walletBalances } from '@/features/wallet/di'
import { TransactionRepositoryImpl } from './data/TransactionRepositoryImpl'
import {
  getTransactionsUseCase,
  recordTransactionUseCase,
  removeTransactionUseCase,
  updateTransactionUseCase,
} from './domain/usecase/transactions'

/** The transaction feature's composition root. Tests mock this module to pass fakes. */
const transactionRepository = new TransactionRepositoryImpl(walletBalances)

export const transactionUseCases = {
  getTransactions: getTransactionsUseCase(transactionRepository),
  record: recordTransactionUseCase(transactionRepository),
  update: updateTransactionUseCase(transactionRepository),
  remove: removeTransactionUseCase(transactionRepository),
}

export type TransactionUseCases = typeof transactionUseCases
