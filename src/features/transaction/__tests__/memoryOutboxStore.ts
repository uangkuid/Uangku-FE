import type { OutboxRow, OutboxStore } from '../data/local/OutboxStore'

/** Stands in for IndexedDB, which jsdom has none of. */
export class MemoryOutboxStore implements OutboxStore {
  readonly rows = new Map<string, OutboxRow>()
  /** The device refuses to write. */
  full = false

  async list(userId: string) {
    return [...this.rows.values()].filter((row) => row.userId === userId).map((row) => ({ ...row }))
  }

  async add(row: OutboxRow) {
    const key = `${row.userId}/${row.id}`
    if (this.full || this.rows.has(key)) throw new Error('refused')
    this.rows.set(key, { ...row })
  }

  async change(
    userId: string,
    id: string,
    change: (row: OutboxRow) => OutboxRow | 'delete' | null,
  ) {
    const key = `${userId}/${id}`
    const row = this.rows.get(key)
    const next = row ? change({ ...row }) : null
    if (next === 'delete') this.rows.delete(key)
    else if (next) this.rows.set(key, next)
    return next !== null
  }

  async delete(userId: string, ids: string[]) {
    if (this.full) throw new Error('refused')
    for (const id of ids) this.rows.delete(`${userId}/${id}`)
  }
}

/** Stands in for `core/crypto/ownEnvelopes`: an envelope names its owner, its context and its text. */
export function fakeOwnEnvelopes() {
  let sealed = 0
  const state = { userId: 'u1' as string | null, keys: 'k1' }
  const owner = () => {
    if (!state.userId) throw new Error('The keys changed')
    return { userId: state.userId }
  }
  return {
    state,
    currentOwner: owner,
    isOwner: ({ userId }: { userId: string }) => userId === state.userId,
    checkOwner({ userId }: { userId: string }) {
      if (userId !== state.userId) throw new Error('The keys changed')
    },
    async seal(_owner: unknown, text: string, context: unknown) {
      return JSON.stringify({ nonce: ++sealed, keys: state.keys, context, text })
    },
    async open(_owner: unknown, envelope: string, context: unknown) {
      const opened = JSON.parse(envelope)
      const same = JSON.stringify(opened.context) === JSON.stringify(context)
      return same && opened.keys === state.keys ? (opened.text as string) : null
    },
  }
}
