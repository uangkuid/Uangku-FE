import type { QueuedDraft, QueuedTransaction } from '../domain/model/QueuedTransaction'
import type { OutboxRepository } from '../domain/OutboxRepository'

/** Stands in for `outboxDi` in the tests of the screens: `rows` is the queue. */
export function fakeOutbox() {
  const rows: QueuedTransaction[] = []
  const at = (id: string) => rows.findIndex((row) => row.id === id)
  const outboxRepository: OutboxRepository = {
    list: async () => rows.map((row) => ({ ...row })),
    async add(content) {
      rows.push(queuedTransaction(content))
    },
    async edit(id, content) {
      if (at(id) < 0 || rows[at(id)]!.attempted) return false
      rows[at(id)] = { ...rows[at(id)]!, content, state: 'pending', reason: null }
      return true
    },
    async remove(id) {
      return at(id) >= 0 && rows.splice(at(id), 1).length > 0
    },
    claim: async () => true,
    async settle(id) {
      rows.splice(at(id), 1)
    },
    release: async () => {},
    async retry(id) {
      rows[at(id)]!.state = 'pending'
    },
    async clear(_userId, ids) {
      for (const id of ids) if (at(id) >= 0) rows.splice(at(id), 1)
      return 'deleted'
    },
    forget() {},
    onChange: () => () => {},
  }
  return { outboxRepository, rows }
}

export function queuedTransaction(
  content: QueuedDraft | null,
  fields: Partial<QueuedTransaction> = {},
): QueuedTransaction {
  return {
    id: content?.draft.id ?? 'lost',
    createdAt: '2025-01-05T05:00:00.000Z',
    state: 'pending',
    reason: null,
    attempted: false,
    content,
    version: '1',
    ...fields,
  }
}

/** An expense of Rp 45.000 on Food from the Cash wallet. */
export const queuedExpense = (id: string): QueuedDraft => ({
  kind: 'transaction',
  draft: {
    id,
    walletId: 'w-cash',
    type: 'expense',
    typeId: 'type-expense',
    categoryId: 'expense-food',
    categoryName: 'Food',
    subCategory: null,
    amount: 45_000,
    notes: 'Warteg',
    date: '2025-01-05',
  },
})
