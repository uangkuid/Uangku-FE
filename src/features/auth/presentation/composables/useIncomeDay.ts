import { computed, shallowRef } from 'vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'
import type { IncomeDay } from '@/features/auth/domain/model/IncomeDay'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'
import { useIncomeDayStore } from '@/features/auth/presentation/stores/incomeDay'

interface DayChange {
  userId: string
  day: number
  pending: boolean
  failure: string
}

/**
 * The income day change that is running or has failed, kept outside the sheet for the reasons
 * `useChangeName` gives. It belongs to one account, so another never sees it.
 */
const change = shallowRef<DayChange | null>(null)

/**
 * The last day the server accepted, and how many it has: a read that started before a save answers
 * with what was there then, so it gives way to the save.
 */
const saved = shallowRef<{ userId: string; day: number; count: number } | null>(null)

export function useIncomeDay() {
  const session = useSessionStore()
  const months = useIncomeDayStore()
  const own = computed(() =>
    change.value && change.value.userId === session.user?.id ? change.value : null,
  )
  const pending = computed(() => own.value?.pending ?? false)
  /** Why the last change failed; empty until one does, and again when the next one starts. */
  const failure = computed(() => own.value?.failure ?? '')
  /** The day that is being saved, or that could not be. */
  const unsaved = computed(() => own.value?.day)

  /** What the last read brought, and how many saves there had been when it started. */
  const read = shallowRef<{ value: IncomeDay; after: number } | null>(null)
  const savedCount = () => saved.value?.count ?? 0
  const openedAfter = savedCount()
  /** What the server has; null until it is known. */
  const stored = computed<IncomeDay | null>(() => {
    const last = saved.value
    if (
      last &&
      last.userId === session.user?.id &&
      last.count > (read.value?.after ?? openedAfter)
    ) {
      return { state: 'set', day: last.day }
    }
    return read.value?.value ?? null
  })
  const loading = shallowRef(false)
  const loadFailure = shallowRef('')

  async function load() {
    if (loading.value) return
    loading.value = true
    loadFailure.value = ''
    try {
      const userId = session.user?.id
      const after = savedCount()
      const value = await authUseCases.readIncomeDay()
      read.value = { value, after }
      // The screens follow what another device may have saved since they read it.
      if (userId && savedCount() === after) {
        months.set(userId, value.state === 'set' ? value.day : 1)
      }
    } catch (error) {
      loadFailure.value = authErrorMessage(reasonOf(error))
    } finally {
      loading.value = false
    }
  }

  /** Saves the day. Returns whether it worked; does nothing while another change runs. */
  async function save(day: number): Promise<boolean> {
    const userId = session.user?.id
    if (!userId || pending.value) return false
    const started: DayChange = { userId, day, pending: true, failure: '' }
    // Another account may have started its own change by the time this one ends.
    const settle = (result: DayChange | null) => {
      if (change.value === started) change.value = result
    }
    change.value = started
    try {
      await authUseCases.updateIncomeDay(day)
      saved.value = { userId, day, count: savedCount() + 1 }
      months.set(userId, day)
      settle(null)
      return true
    } catch (error) {
      settle({ ...started, pending: false, failure: authErrorMessage(reasonOf(error)) })
      return false
    }
  }

  /** Forgets a failure the user has seen; a change that still runs stays. */
  function dismissFailure() {
    if (own.value && !own.value.pending) change.value = null
  }

  return { load, save, dismissFailure, stored, loading, loadFailure, pending, failure, unsaved }
}
