import { watch } from 'vue'
import { connection, reportDevice } from './connection'
import { sendRequest } from './http'

/** How often the backend is asked for while it cannot be reached. */
export const PROBE_INTERVAL_MS = 15_000

/**
 * Follows the device's network, and while the backend cannot be reached asks for something small and
 * public until it answers. Returns the function that stops.
 */
export function watchConnection(): () => void {
  let timer: ReturnType<typeof setInterval> | undefined
  let probing = false

  async function probe() {
    if (probing || connection.value !== 'unreachable' || document.hidden) return
    probing = true
    try {
      // How it went is reported by the request itself.
      await sendRequest('/general/feature-status')
    } catch {
      // Any answer will do, and without one the next try follows.
    } finally {
      probing = false
    }
  }

  const onOnline = () => {
    reportDevice(true)
    void probe()
  }
  const onOffline = () => reportDevice(false)
  const onVisible = () => void probe()

  const stopWatching = watch(
    connection,
    (state) => {
      clearInterval(timer)
      timer = state === 'unreachable' ? setInterval(probe, PROBE_INTERVAL_MS) : undefined
    },
    { immediate: true, flush: 'sync' },
  )
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', onVisible)

  return () => {
    stopWatching()
    clearInterval(timer)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    document.removeEventListener('visibilitychange', onVisible)
  }
}
