import { keyring } from '@/core/crypto/keyring'
import { offlineCache, type OfflineCache } from './OfflineCache'

/** How long to wait for more before keeping them: a list raises many at once. */
const SAVE_AFTER_MS = 300

/**
 * The highest revision seen of each record of one kind. A lower one later on is a rollback: the server
 * serving an older, still validly signed version. On a trusted device it outlives a reload.
 */
export class HighestRevisions {
  private readonly seen = new Map<string, number>()
  private restoring: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly name: string,
    private readonly cache: OfflineCache = offlineCache,
  ) {}

  /** Records `revision` for `id` and tells whether it is at least the highest seen so far. */
  raise(id: string, revision: number): boolean {
    if (!this.isCurrent(id, revision)) return false
    if (this.seen.get(id) !== revision) {
      this.seen.set(id, revision)
      this.saveSoon()
    }
    return true
  }

  isCurrent(id: string, revision: number): boolean {
    return revision >= (this.seen.get(id) ?? 0)
  }

  has(id: string): boolean {
    return this.seen.has(id)
  }

  /** Another account starts without any. */
  clear() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.seen.clear()
    this.restoring = null
  }

  /** Brings back those of before the reload; to wait for before the first is compared. */
  restore(): Promise<void> {
    if (!this.cache.available) return Promise.resolve()
    this.restoring ??= this.merge()
    return this.restoring
  }

  private async merge(): Promise<void> {
    const userId = keyring.userId
    const saved = await this.cache.read<[id: string, revision: number][]>(this.name)
    if (!saved || keyring.userId !== userId) return
    for (const [id, revision] of saved.value) {
      if (this.isCurrent(id, revision)) this.seen.set(id, revision)
    }
  }

  private saveSoon() {
    if (this.timer !== undefined || !this.cache.available) return
    const userId = keyring.userId
    this.timer = setTimeout(async () => {
      this.timer = undefined
      // Read again: another tab may have seen higher ones.
      await this.merge()
      if (keyring.userId === userId) void this.cache.write(this.name, [...this.seen])
    }, SAVE_AFTER_MS)
  }
}
