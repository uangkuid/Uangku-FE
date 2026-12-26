import type {
  TransactionChanges,
  TransactionDraft,
  Transfer,
  TransferChanges,
  TransferDirection,
  TransferDraft,
  UserTransaction,
} from '../model/UserTransaction'
import type {
  BeforeSend,
  OnOpened,
  SavedTransaction,
  SavedTransfer,
  TransactionRepository,
} from '../TransactionRepository'

export function getTransactionsUseCase(repository: TransactionRepository) {
  return (from: string, to: string, onOpened?: OnOpened): Promise<UserTransaction[]> =>
    repository.getTransactions(from, to, onOpened)
}

export function getFamilyTransactionsUseCase(repository: TransactionRepository) {
  return (
    familyId: string,
    from: string,
    to: string,
    onOpened?: OnOpened,
  ): Promise<UserTransaction[]> => repository.getFamilyTransactions(familyId, from, to, onOpened)
}

export function recordTransactionUseCase(repository: TransactionRepository) {
  return (draft: TransactionDraft, beforeSend?: BeforeSend): Promise<SavedTransaction> =>
    repository.record({ ...draft, notes: draft.notes.trim() }, beforeSend)
}

export function updateTransactionUseCase(repository: TransactionRepository) {
  return (stored: UserTransaction, changes: TransactionChanges): Promise<SavedTransaction> =>
    repository.update(stored, { ...changes, notes: changes.notes.trim() })
}

export function removeTransactionUseCase(repository: TransactionRepository) {
  return (stored: UserTransaction): Promise<number> => repository.remove(stored)
}

export function recordTransferUseCase(repository: TransactionRepository) {
  return (draft: TransferDraft, beforeSend?: BeforeSend): Promise<SavedTransfer> =>
    repository.recordTransfer({ ...draft, notes: draft.notes.trim() }, beforeSend)
}

export function updateTransferUseCase(repository: TransactionRepository) {
  return (stored: Transfer, changes: TransferChanges): Promise<SavedTransfer> =>
    repository.updateTransfer(stored, { ...changes, notes: changes.notes.trim() })
}

export function removeTransferUseCase(repository: TransactionRepository) {
  return (stored: Transfer): Promise<Record<TransferDirection, number>> =>
    repository.removeTransfer(stored)
}
