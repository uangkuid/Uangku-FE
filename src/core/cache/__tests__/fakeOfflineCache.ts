import type { SavedCopy } from '../OfflineCache'

const cloned = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** Stands in for `offlineCache` in the tests of the stores: `available`, and in plaintext. */
export function fakeOfflineCache() {
  const copies = new Map<string, SavedCopy<unknown>>()
  return {
    available: true,
    copies,
    async read(name: string) {
      return cloned(copies.get(name) ?? null)
    },
    async write(name: string, value: unknown, savedAt = Date.now()) {
      copies.set(name, cloned({ value, savedAt }))
    },
    async update(
      name: string,
      change: (saved: SavedCopy<unknown> | null) => SavedCopy<unknown> | null,
    ) {
      const next = change(cloned(copies.get(name) ?? null))
      if (next) copies.set(name, cloned(next))
    },
    async remove(matches: (name: string) => boolean) {
      for (const name of copies.keys()) if (matches(name)) copies.delete(name)
    },
  }
}
export type FakeOfflineCache = ReturnType<typeof fakeOfflineCache>
