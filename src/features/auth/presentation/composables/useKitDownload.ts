import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { downloadFile } from '@/core/platform/files'
import { useSessionStore } from '@/core/session/sessionStore'
import { EMERGENCY_KIT_FILE, loadEmergencyKitWriter } from '../emergencyKitPdf'

/**
 * Downloads an Emergency Kit for the signed-in user from a sheet. `secretKey` is read at the click,
 * and again after the PDF library has loaded: a key that is gone by then leaves no file behind.
 */
export function useKitDownload(secretKey: () => string | null) {
  const router = useRouter()
  const session = useSessionStore()
  const busy = ref(false)
  const failed = ref(false)
  let closed = false
  onUnmounted(() => (closed = true))

  // Loaded ahead, so that the download does not wait for the library after the click.
  onMounted(() => {
    // Downloading tries again and reports the failure.
    loadEmergencyKitWriter().catch(() => {})
  })

  async function download() {
    const user = session.user
    const key = secretKey()
    if (!user || !key || busy.value) return
    busy.value = true
    failed.value = false
    try {
      const write = await loadEmergencyKitWriter()
      // Closed, or signed out (perhaps from another tab) while the library loaded.
      if (closed || secretKey() !== key) return
      const signIn = router.resolve({ name: 'login' }).href
      downloadFile(
        write({
          name: user.name,
          email: user.email,
          secretKey: key,
          signInUrl: new URL(signIn, window.location.origin).href,
          createdOn: new Date(),
        }),
        EMERGENCY_KIT_FILE,
      )
    } catch {
      failed.value = true
    } finally {
      busy.value = false
    }
  }

  return { busy, failed, download }
}
