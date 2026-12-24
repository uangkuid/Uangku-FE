import type { CategoryType } from '@/core/model'
import type { UserTransaction } from '../../domain/model/UserTransaction'
import type { TransactionDto } from './dto'

/** The backend's transaction types, by name in lower case. */
const TYPES: Record<string, CategoryType> = { income: 'income', spending: 'expense' }

/** What a transaction's envelopes hold; null where one did not open. */
export interface OpenedFields {
  amount: number | null
  notes: string | null
  /** Written by a member whose keys are not verified on this device. */
  unverified?: boolean
}

/** One that does not fully open keeps neither its amount nor its note: half would read as all. */
export function toUserTransaction(
  dto: TransactionDto,
  { amount, notes, unverified = false }: OpenedFields,
): UserTransaction {
  const type = TYPES[dto.transaction_type.name?.toLowerCase() ?? ''] ?? null
  const opened = type !== null && amount !== null && notes !== null
  return {
    id: dto.id,
    walletId: dto.wallet.id,
    type,
    categoryId: dto.categories.id,
    categoryName: dto.categories.name ?? 'Others',
    subCategory: dto.sub_categories && { id: dto.sub_categories.id, name: dto.sub_categories.name },
    // The type gives the direction, so a client that sealed spending as a negative reads the same.
    amount: opened ? Math.abs(amount) : null,
    notes: opened ? notes : null,
    date: dto.transaction_date,
    revision: dto.revision,
    family: (dto.wallet.family_id ?? null) !== null,
    recordedBy: dto.recorded_by,
    recordedAt: dto.created_at,
    unverified,
  }
}
