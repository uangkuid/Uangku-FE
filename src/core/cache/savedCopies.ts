import { computed, reactive, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { connection } from '@/core/network/connection'
import { useSessionStore } from '@/core/session/sessionStore'
import { offlineCache } from './OfflineCache'

interface Shown {
  savedAt: number
  /** The server was asked for something newer, and did not give it. */
  failed: boolean
}

/**
 * Which of the lists on the screens are this device's copies (`offlineCache`) rather than the
 * server's answer. The stores report it, and read again when there is reason to.
 */
export const useSavedCopiesStore = defineStore('savedCopies', () => {
  const session = useSessionStore()
  const shown = reactive(new Map<string, Shown>())
  const tries = ref(0)

  watch(
    () => session.user?.id,
    () => shown.clear(),
    { flush: 'sync' },
  )

  /** Whether the server can be asked, and knows who is asking. */
  const reachable = computed(() => connection.value === 'online' && !session.offline)
  /** The age of the oldest copy on show; null while all is the server's. */
  const since = computed(() =>
    shown.size ? Math.min(...[...shown.values()].map(({ savedAt }) => savedAt)) : null,
  )
  const failed = computed(() => [...shown.values()].some((copy) => copy.failed))

  function show(name: string, savedAt: number) {
    shown.set(name, { savedAt, failed: false })
  }

  function fail(name: string) {
    const copy = shown.get(name)
    if (copy) copy.failed = true
  }

  /** The server's answer took its place. */
  function settle(name: string) {
    shown.delete(name)
  }

  function has(name: string) {
    return shown.has(name)
  }

  function refresh() {
    tries.value++
  }

  /** Calls `read` when the server can be reached again, and when the user asks to try. */
  function onRefresh(read: () => void) {
    watch([reachable, tries], ([now, count], [, before]) => {
      if (offlineCache.available && (now || count !== before)) read()
    })
  }

  /** Why a list is missing: without the server, that this device has no copy; else `otherwise`. */
  function missingText(otherwise: string) {
    return offlineCache.available && !reachable.value
      ? "This isn't saved on this device. Reconnect to see it."
      : otherwise
  }

  return { reachable, since, failed, show, fail, settle, has, refresh, onRefresh, missingText }
})
