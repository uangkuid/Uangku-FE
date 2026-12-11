import { ref } from 'vue'
import { authUseCases } from '@/features/auth/di'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'

/**
 * The state of the photo upload, kept outside the My Account sheet like `useLogout`: the sheet can
 * be closed while the request runs, and a second one must not start meanwhile.
 */
const pending = ref(false)
/** Why the last photo change failed; empty until one does, and again when the next one starts. */
const failure = ref('')

/** Uploads the cropped photo. Returns whether it worked; does nothing while another upload runs. */
async function upload(photo: Blob): Promise<boolean> {
  if (pending.value) return false
  pending.value = true
  failure.value = ''
  try {
    // The session store shows the new picture as soon as the server accepts it.
    await authUseCases.updateAvatar(photo)
    return true
  } catch (error) {
    failure.value = authErrorMessage(reasonOf(error))
    return false
  } finally {
    pending.value = false
  }
}

function fail(message: string) {
  failure.value = message
}

export function useChangePhoto() {
  return { upload, fail, pending, failure }
}
