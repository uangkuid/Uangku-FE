import { ref } from 'vue'
import { authUseCases } from '@/features/auth/di'

/**
 * A sign-out request is on its way. Kept outside the My Account sheet, which unmounts when it is
 * closed: a sheet opened again while the request is pending must not send a second one.
 */
const pending = ref(false)

/** Signs the user out. Does nothing while another sign-out is pending; throws when it fails. */
export async function logout(): Promise<void> {
  if (pending.value) return
  pending.value = true
  try {
    // On success the session is gone: sessionWiring closes every overlay and goes to the login.
    await authUseCases.signOut()
  } finally {
    pending.value = false
  }
}

export const logoutPending = pending
