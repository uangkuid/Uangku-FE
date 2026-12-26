import { keyring } from '@/core/crypto/keyring'
import { offlineCache, type OfflineCache } from './OfflineCache'

/** How long to wait for more before keeping them: a list proves many at once. */
const SAVE_AFTER_MS = 300

/**
 * The highest revision seen of each record of one kind. A lower one later on is a rollback: the server
 * serving an older, still validly signed version. On a trusted device those that were proven outlive a
 * reload. The others do not: a number that the server made up would lock the record out for good.
 */
export class HighestRevisions {
  private readonly seen = new Map<string, number>()
  private readonly proven = new Map<string, number>()
  private restoring: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly name: string,
    private readonly cache: OfflineCache = offlineCache,
  ) {}

  /** Records `revision` for `id` and tells whether it is at least the highest seen so far. */
  raise(id: string, revision: number): boolean {
    return raise(this.seen, id, revision)
  }

  /** Like `raise`, once a signature showed that the revision exists, or the user has just made it. */
  prove(id: string, revision: number) {
    raise(this.seen, id, revision)
    if (this.proven.get(id) === revision || !raise(this.proven, id, revision)) return
    this.saveSoon()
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
    this.proven.clear()
    this.restoring = null
  }

  /** Brings back those of before the reload; to wait for before the first is compared. */
  restore(): Promise<void> {
    if (!this.cache.available) return Promise.resolve()
    this.restoring ??= (async () => {
      const userId = keyring.userId
      const saved = await this.cache.read<Saved>(this.name)
      if (saved && keyring.userId === userId) this.merge(saved.value)
    })()
    return this.restoring
  }

  private merge(saved: Saved) {
    for (const [id, revision] of saved) {
      raise(this.seen, id, revision)
      raise(this.proven, id, revision)
    }
  }

  private saveSoon() {
    if (this.timer !== undefined || !this.cache.available) return
    const userId = keyring.userId
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (keyring.userId !== userId) return
      const mine = [...this.proven]
      void this.cache.update<Saved>(this.name, (saved) => {
        // Another tab may have proven higher ones.
        const highest = new Map(saved?.value)
        for (const [id, revision] of mine) raise(highest, id, revision)
        return { value: [...highest], savedAt: Date.now() }
      })
    }, SAVE_AFTER_MS)
  }
}

type Saved = [id: string, revision: number][]

function raise(highest: Map<string, number>, id: string, revision: number): boolean {
  if (revision < (highest.get(id) ?? 0)) return false
  highest.set(id, revision)
  return true
}
