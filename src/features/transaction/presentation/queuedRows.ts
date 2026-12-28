import type { UnsyncedCount } from '@/features/wallet/presentation/walletAccount'
import type { QueuedTransaction, QueueFailure } from '../domain/model/QueuedTransaction'
import { recordedTransfer, type UserTransaction } from '../domain/model/UserTransaction'

/**
 * One in the queue as the lists hold it: a transfer is two. They are only ever in personal wallets.
 * `quiet` as in the `outbox` store's `isQuiet`.
 */
export function rowsOf(
  entry: QueuedTransaction,
  recordedBy: string,
  quiet = false,
): UserTransaction[] {
  const { content, createdAt: recordedAt } = entry
  const unsynced = quiet ? 'sending' : entry.state
  if (!content) return []
  if (content.kind === 'transfer') {
    const sides = recordedTransfer(content.draft, { out: false, in: false }, recordedBy)
    return [sides.out, sides.in].map((side) => ({ ...side, recordedAt, unsynced }))
  }
  const { typeId: _typeId, ...fields } = content.draft
  return [
    {
      ...fields,
      transfer: null,
      revision: 1,
      family: false,
      recordedBy,
      recordedAt,
      unverified: false,
      unsynced,
    },
  ]
}

/**
 * Says that a balance or total already counts what is only on this device, or that it may lack some;
 * empty when there is nothing to say.
 */
export function unsyncedText({ included, unsure }: UnsyncedCount = { included: 0, unsure: 0 }) {
  if (!included) return unsure ? `${unsure} not synced may be missing` : ''
  return `Includes ${included} not synced` + (unsure ? `, ${unsure} more may be missing` : '')
}

export const QUEUE_FAILURE_COPY: Record<QueueFailure, string> = {
  tooLarge: 'It would make the wallet’s balance too large. Edit it, or delete it.',
  refused:
    'Orata didn’t accept it. Its wallet or category may be gone. Edit it, try again, or delete it.',
  unknown: 'Its wallet couldn’t be opened here. Try again, or edit it.',
}
