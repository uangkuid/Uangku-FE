import { EnvelopeContextInput } from '@uangku/core-crypto'
import { checkOwner, currentOwner, open, seal, type Owner } from '@/core/crypto/ownEnvelopes'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { safeStorage } from '@/core/platform/safeStorage'
import type {
  QueuedDraft,
  QueuedTransaction,
  QueueFailure,
} from '../domain/model/QueuedTransaction'
import type { OutboxRepository } from '../domain/OutboxRepository'
import { IndexedDbOutboxStore, type OutboxRow, type OutboxStore } from './local/OutboxStore'

/**
 * Says that this device may hold a queue, so that it is looked at also once offline mode is off: what
 * was recorded still has to reach the backend.
 */
export const OUTBOX_MARK = 'uangku.outbox'
/** The ids that were to be deleted when the device refused. */
export const DISCARDED_KEY = 'uangku.outbox-discarded'
const CHANNEL_NAME = 'uangku-outbox'

/** No table of the backend, so that what is sealed here never passes for a record of it. */
const contextOf = (userId: string, id: string) =>
  new EnvelopeContextInput('outbox', id, 'draft', userId, 1)

/**
 * The contents are sealed to the user's own key, like what the backend keeps, and not with the cache
 * key: a password that was changed on another device leaves the queue readable.
 */
export class OutboxRepositoryImpl implements OutboxRepository {
  /** What was opened, by its envelope: the queue is read after every change. */
  private opened = new Map<string, QueuedDraft | null>()
  private openedFor: string | null = null
  private channel: BroadcastChannel | null | undefined
  private readonly handlers = new Set<() => void>()

  constructor(private readonly store: OutboxStore = new IndexedDbOutboxStore()) {}

  async list(): Promise<QueuedTransaction[]> {
    if (!offlineModeEnabled() && safeStorage.get(OUTBOX_MARK) === null) return []
    const owner = currentOwner()
    const rows = await this.withoutDiscarded(owner.userId, await this.store.list(owner.userId))
    rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    const known = this.openedFor === owner.userId ? this.opened : new Map<string, never>()
    const contents = await Promise.all(
      rows.map((row) =>
        known.has(row.sealed) ? (known.get(row.sealed) ?? null) : unseal(owner, row),
      ),
    )
    checkOwner(owner)
    this.openedFor = owner.userId
    this.opened = new Map(rows.map((row, index) => [row.sealed, contents[index]!]))
    return rows.map(({ id, createdAt, state, reason, attempted, sealed }, index) => ({
      id,
      createdAt,
      state,
      reason,
      attempted,
      content: contents[index]!,
      version: sealed,
    }))
  }

  async add(content: QueuedDraft): Promise<void> {
    const owner = currentOwner()
    const { id } = content.draft
    const sealed = await sealDraft(owner, content)
    checkOwner(owner)
    safeStorage.set(OUTBOX_MARK, '1')
    // Without it nobody would look for the draft once offline mode is off.
    if (safeStorage.get(OUTBOX_MARK) === null) throw new Error('The device keeps nothing')
    await this.store.add({
      userId: owner.userId,
      id,
      createdAt: new Date().toISOString(),
      state: 'pending',
      reason: null,
      attempted: false,
      sealed,
    })
    this.tellOthers(owner.userId)
    // The browser may otherwise delete it when the device runs out of space.
    void navigator.storage?.persist?.().catch(() => false)
  }

  async edit(id: string, content: QueuedDraft): Promise<boolean> {
    const owner = currentOwner()
    const sealed = await sealDraft(owner, content)
    checkOwner(owner)
    return this.change(owner.userId, id, (row) =>
      row.attempted ? null : { ...row, state: 'pending', reason: null, sealed },
    )
  }

  remove(id: string): Promise<boolean> {
    return this.change(currentOwner().userId, id, (row) => (row.attempted ? null : 'delete'))
  }

  claim({ id, version }: QueuedTransaction): Promise<boolean> {
    return this.change(currentOwner().userId, id, (row) =>
      row.sealed === version && row.state === 'pending' ? { ...row, attempted: true } : null,
    )
  }

  async settle(id: string): Promise<void> {
    await this.change(currentOwner().userId, id, () => 'delete')
  }

  async release(id: string, reason?: QueueFailure): Promise<void> {
    await this.change(currentOwner().userId, id, (row) => ({
      ...row,
      attempted: false,
      ...(reason && { state: 'failed', reason }),
    }))
  }

  async retry(id: string): Promise<void> {
    await this.change(currentOwner().userId, id, (row) =>
      row.state === 'failed' ? { ...row, state: 'pending', reason: null } : null,
    )
  }

  async clear(userId: string, ids: string[]): Promise<void> {
    try {
      await this.store.delete(userId, ids)
    } catch (error) {
      saveDiscarded([...discardedIds(), ...ids])
      throw error
    } finally {
      this.tellOthers(userId)
    }
  }

  /** What the user chose to lose never comes back, nor is it sent: deleting it is tried again. */
  private async withoutDiscarded(userId: string, rows: OutboxRow[]): Promise<OutboxRow[]> {
    const discarded = new Set(discardedIds())
    const ids = rows.map(({ id }) => id).filter((id) => discarded.has(id))
    if (!ids.length) return rows
    try {
      await this.store.delete(userId, ids)
      saveDiscarded(discardedIds().filter((id) => !ids.includes(id)))
    } catch {
      // Next time, then.
    }
    return rows.filter(({ id }) => !discarded.has(id))
  }

  forget() {
    this.opened.clear()
    this.openedFor = null
  }

  onChange(handler: () => void): () => void {
    this.getChannel()
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  private async change(...args: Parameters<OutboxStore['change']>): Promise<boolean> {
    const changed = await this.store.change(...args)
    if (changed) this.tellOthers(args[0])
    return changed
  }

  private tellOthers(userId: string) {
    this.getChannel()?.postMessage(userId)
  }

  private getChannel() {
    if (this.channel !== undefined) return this.channel
    this.channel =
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME)
    this.channel?.addEventListener('message', ({ data }: MessageEvent<string>) => {
      // Another account's is not this one's business.
      if (data === this.openedFor) for (const handler of this.handlers) handler()
    })
    return this.channel
  }
}

function discardedIds(): string[] {
  try {
    const saved: unknown = JSON.parse(safeStorage.get(DISCARDED_KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

function saveDiscarded(ids: string[]) {
  if (ids.length) safeStorage.set(DISCARDED_KEY, JSON.stringify(ids))
  else safeStorage.remove(DISCARDED_KEY)
}

function sealDraft(owner: Owner, content: QueuedDraft): Promise<string> {
  return seal(owner, JSON.stringify(content), contextOf(owner.userId, content.draft.id))
}

async function unseal(owner: Owner, { id, sealed }: OutboxRow): Promise<QueuedDraft | null> {
  const text = await open(owner, sealed, contextOf(owner.userId, id))
  return text === null ? null : (JSON.parse(text) as QueuedDraft)
}
