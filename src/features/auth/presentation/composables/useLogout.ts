import { ref } from 'vue'
import { authUseCases } from '@/features/auth/di'
import { useSessionStore } from '@/core/session/sessionStore'
import { useOutboxStore } from '@/features/transaction/presentation/stores/outbox'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'

/**
 * The state of the sign-out, kept outside the My Account sheet, which unmounts when it is closed: a
 * sheet opened again while a request is pending must not send a second one, and one that fails
 * after the sheet was closed still has to be told to the sheet that is open next.
 */
const pending = ref(false)
/** Why the last sign-out failed; empty until one does, and again when the next one starts. */
const failure = ref('')

const NOT_DELETED = {
  hidden:
    "Some transactions couldn't be deleted from this device yet. They won't sync, and we'll delete them the next time you sign in here.",
  kept: "Some transactions couldn't be deleted from this device. They may sync the next time you sign in here.",
}

/**
 * Signs the user out. Does nothing while another sign-out is pending. Those in `discard`,
 * which were not synced, are deleted once the sign-out worked; any other stays on this device for the
 * next sign-in.
 */
async function logout(discard: string[] = []): Promise<void> {
  if (pending.value) return
  pending.value = true
  failure.value = ''
  const session = useSessionStore()
  const userId = session.user?.id
  const outbox = useOutboxStore()
  try {
    // On success the session is gone: sessionWiring closes every overlay and goes to the login.
    await authUseCases.signOut()
    if (discard.length && userId) {
      const outcome = await outbox.clear(userId, discard)
      // The login screen says it, if it is still there.
      if (outcome !== 'deleted' && session.status === 'signedOut') {
        session.notice = NOT_DELETED[outcome]
      }
    }
  } catch (error) {
    failure.value = authErrorMessage(reasonOf(error))
  } finally {
    pending.value = false
  }
}

export function useLogout() {
  return { logout, pending, failure }
}
