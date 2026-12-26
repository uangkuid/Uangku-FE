import type { QueuedTransaction, QueueFailure } from '../domain/model/QueuedTransaction'
import { recordedTransfer, type UserTransaction } from '../domain/model/UserTransaction'

/** One in the queue as the lists hold it: a transfer is two. They are only ever in personal wallets. */
export function rowsOf(entry: QueuedTransaction, recordedBy: string): UserTransaction[] {
  const { content, createdAt: recordedAt, state: unsynced } = entry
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

/** Says that a balance or total already counts what is only on this device; empty when none is. */
export function unsyncedText(count: number | undefined): string {
  return count ? `Includes ${count} not synced` : ''
}

export const QUEUE_FAILURE_COPY: Record<QueueFailure, string> = {
  tooLarge: 'It would make the wallet’s balance too large. Edit it, or delete it.',
  refused:
    'Orata didn’t accept it. Its wallet or category may be gone. Edit it, try again, or delete it.',
  unknown: 'Its wallet couldn’t be opened here. Try again, or edit it.',
}
