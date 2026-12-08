import { ref } from 'vue'
import { authUseCases } from '@/features/auth/di'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'

/**
 * The state of the sign-out, kept outside the My Account sheet, which unmounts when it is closed: a
 * sheet opened again while a request is pending must not send a second one, and one that fails
 * after the sheet was closed still has to be told to the sheet that is open next.
 */
const pending = ref(false)
/** Why the last sign-out failed; empty until one does, and again when the next one starts. */
const failure = ref('')

/** Signs the user out. Does nothing while another sign-out is pending. */
async function logout(): Promise<void> {
  if (pending.value) return
  pending.value = true
  failure.value = ''
  try {
    // On success the session is gone: sessionWiring closes every overlay and goes to the login.
    await authUseCases.signOut()
  } catch (error) {
    failure.value = authErrorMessage(reasonOf(error))
  } finally {
    pending.value = false
  }
}

export function useLogout() {
  return { logout, pending, failure }
}
