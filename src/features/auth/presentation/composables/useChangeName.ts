import { computed, shallowRef } from 'vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'

interface NameChange {
  userId: string
  name: string
  pending: boolean
  failure: string
}

/**
 * The name change that is running or has failed, kept outside the sheet like `useChangePhoto`: the
 * sheet can be closed while the request runs, and a second one must not start meanwhile, or the
 * older answer could arrive last and win. It belongs to one account, so another never sees it.
 */
const change = shallowRef<NameChange | null>(null)

export function useChangeName() {
  const session = useSessionStore()
  const own = computed(() =>
    change.value && change.value.userId === session.user?.id ? change.value : null,
  )
  const pending = computed(() => own.value?.pending ?? false)
  /** Why the last change failed; empty until one does, and again when the next one starts. */
  const failure = computed(() => own.value?.failure ?? '')
  /** The name that is being saved, or that could not be. */
  const unsaved = computed(() => own.value?.name)

  /** Saves the name. Returns whether it worked; does nothing while another change runs. */
  async function save(name: string): Promise<boolean> {
    const userId = session.user?.id
    if (!userId || pending.value) return false
    const started: NameChange = { userId, name, pending: true, failure: '' }
    // Another account may have started its own change by the time this one ends.
    const settle = (result: NameChange | null) => {
      if (change.value === started) change.value = result
    }
    change.value = started
    try {
      // The session store shows the new name as soon as the server accepts it.
      await authUseCases.updateName(name)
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

  return { save, dismissFailure, pending, failure, unsaved }
}
