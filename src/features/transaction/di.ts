import { FamilyEnvelopes } from '@/core/crypto/familyEnvelopes'
import { familyKeyUseCases } from '@/features/family/di'
import { walletBalances } from '@/features/wallet/di'
import { TransactionRepositoryImpl } from './data/TransactionRepositoryImpl'
import {
  getFamilyTransactionsUseCase,
  getTransactionsUseCase,
  recordTransactionUseCase,
  recordTransferUseCase,
  removeTransactionUseCase,
  removeTransferUseCase,
  updateTransactionUseCase,
  updateTransferUseCase,
} from './domain/usecase/transactions'

/** The transaction feature's composition root. Tests mock this module to pass fakes. */
const transactionRepository = new TransactionRepositoryImpl(
  walletBalances,
  new FamilyEnvelopes((familyId) => familyKeyUseCases.openFamilyKey(familyId)),
)

export const transactionUseCases = {
  getTransactions: getTransactionsUseCase(transactionRepository),
  getFamilyTransactions: getFamilyTransactionsUseCase(transactionRepository),
  record: recordTransactionUseCase(transactionRepository),
  update: updateTransactionUseCase(transactionRepository),
  remove: removeTransactionUseCase(transactionRepository),
  recordTransfer: recordTransferUseCase(transactionRepository),
  updateTransfer: updateTransferUseCase(transactionRepository),
  removeTransfer: removeTransferUseCase(transactionRepository),
}

export type TransactionUseCases = typeof transactionUseCases
