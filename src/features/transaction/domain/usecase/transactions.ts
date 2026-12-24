import type {
  TransactionChanges,
  TransactionDraft,
  UserTransaction,
} from '../model/UserTransaction'
import type { SavedTransaction, TransactionRepository } from '../TransactionRepository'

export function getTransactionsUseCase(repository: TransactionRepository) {
  return (from: string, to: string): Promise<UserTransaction[]> =>
    repository.getTransactions(from, to)
}

export function getFamilyTransactionsUseCase(repository: TransactionRepository) {
  return (familyId: string, from: string, to: string): Promise<UserTransaction[]> =>
    repository.getFamilyTransactions(familyId, from, to)
}

export function recordTransactionUseCase(repository: TransactionRepository) {
  return (draft: TransactionDraft): Promise<SavedTransaction> =>
    repository.record({ ...draft, notes: draft.notes.trim() })
}

export function updateTransactionUseCase(repository: TransactionRepository) {
  return (stored: UserTransaction, changes: TransactionChanges): Promise<SavedTransaction> =>
    repository.update(stored, { ...changes, notes: changes.notes.trim() })
}

export function removeTransactionUseCase(repository: TransactionRepository) {
  return (stored: UserTransaction): Promise<number> => repository.remove(stored)
}
