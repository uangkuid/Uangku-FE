import { computed, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'

/** The day, as this device keeps it (`offlineCache`). */
const COPY = 'income-day'

interface Known {
  userId: string
  day: number
  /** It could not be read, or is this device's copy, so the next `load` asks again. */
  failed?: boolean
}

/**
 * The day the user's month starts on, for every screen that adds up a month: their income day, and
 * the 1st while none is saved, or it cannot be read. Read once per account. Until there is an answer, a
 * device with one goes by its copy.
 */
export const useIncomeDayStore = defineStore('incomeDay', () => {
  const session = useSessionStore()
  const copies = useSavedCopiesStore()
  const known = shallowRef<Known | null>(null)
  const own = computed(() => (known.value?.userId === session.user?.id ? known.value : null))

  const startDay = computed(() => own.value?.day ?? 1)
  /** Whether the day is settled: a month added up before it is would change under the reader. */
  const ready = computed(() => !session.user || !!own.value)

  let reading: string | null = null

  async function load() {
    const userId = session.user?.id
    if (!userId || reading === userId || (own.value && !own.value.failed)) return
    reading = userId
    let before = known.value
    const copy = async () => {
      if (own.value || !offlineCache.available) return
      const saved = await offlineCache.read<number>(COPY)
      if (!saved || reading !== userId || known.value !== before) return
      known.value = before = { userId, day: saved.value, failed: true }
      copies.show(COPY, saved.savedAt)
    }
    const copied = copy()
    let result: Known
    try {
      const stored = await authUseCases.readIncomeDay()
      result = { userId, day: stored.state === 'set' ? stored.day : 1 }
    } catch {
      await copied
      result = { userId, day: 1, failed: true }
    }
    const last = own.value
    if (reading === userId) reading = null
    // What was known, the copy say, says more than a failure.
    if (result.failed && last) return copies.fail(COPY)
    // Another account's answer says nothing here, and a day saved while the read ran is newer.
    if (session.user?.id === userId && known.value === before) keep(result)
  }

  function keep(next: Known) {
    known.value = next
    if (next.failed) return
    copies.settle(COPY)
    void offlineCache.write(COPY, next.day)
  }

  copies.onRefresh(() => {
    if (own.value?.failed) void load()
  })

  /** Records what the server has now; ignored when the session belongs to another user by now. */
  function set(userId: string, day: number) {
    if (session.user?.id === userId) keep({ userId, day })
  }

  return { startDay, ready, load, set }
})
