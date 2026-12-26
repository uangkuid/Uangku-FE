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
  }
}
export type FakeOfflineCache = ReturnType<typeof fakeOfflineCache>
