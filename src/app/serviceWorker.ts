import { ref } from 'vue'
import { Workbox } from 'workbox-window'

/** How often a tab that stays open looks for a new version, when it is looked at. */
const CHECK_INTERVAL_MS = 60 * 60 * 1000

/** A new version of the app is on the device, and waits for `applyUpdate`. */
export const updateReady = ref(false)

let accepted = false
let registration: ServiceWorkerRegistration | undefined

/**
 * Installs the service worker, which keeps the app's files on the device so that it opens without a
 * connection. Only the built app has one. A new version never takes over on its own: a reload drops
 * the keys and whatever is being typed, so the user says when.
 */
export async function registerServiceWorker(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const worker = new Workbox('/sw.js')
  worker.addEventListener('waiting', () => (updateReady.value = true))
  worker.addEventListener('controlling', ({ isUpdate }) => {
    if (accepted) window.location.reload()
    // Another tab accepted it: this one still runs the old version.
    else if (isUpdate) updateReady.value = true
  })
  try {
    registration = await worker.register()
  } catch {
    // Refused, as in some private windows: the app then needs a connection to open.
    return
  }

  let checkedAt = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checkedAt < CHECK_INTERVAL_MS) return
    checkedAt = Date.now()
    // Without a connection there is nothing to find.
    registration?.update().catch(() => undefined)
  })
}

/** Switches to the new version, which reloads the page. */
export function applyUpdate() {
  accepted = true
  const waiting = registration?.waiting
  // None is waiting when another tab let it in already.
  if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' })
  else window.location.reload()
}
