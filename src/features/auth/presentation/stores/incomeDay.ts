import { computed, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'

interface Known {
  userId: string
  day: number
  /** It could not be read, so the next `load` asks again. */
  failed?: boolean
}

/**
 * The day the user's month starts on, for every screen that adds up a month: their income day, and
 * the 1st while none is saved, or it cannot be read. Read once per account.
 */
export const useIncomeDayStore = defineStore('incomeDay', () => {
  const session = useSessionStore()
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
    const before = known.value
    let result: Known
    try {
      const stored = await authUseCases.readIncomeDay()
      result = { userId, day: stored.state === 'set' ? stored.day : 1 }
    } catch {
      result = { userId, day: 1, failed: true }
    }
    if (reading === userId) reading = null
    // Another account's answer says nothing here, and a day saved while the read ran is newer.
    if (session.user?.id === userId && known.value === before) known.value = result
  }

  /** Records what the server has now; ignored when the session belongs to another user by now. */
  function set(userId: string, day: number) {
    if (session.user?.id === userId) known.value = { userId, day }
  }

  return { startDay, ready, load, set }
})
