import { ref } from 'vue'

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
 *
 * `loadScreens` loads the screens not opened yet. Once any tab lets the new version in, this one's
 * files leave the device, and a tab that stays on it must still be able to open them.
 */
export async function registerServiceWorker(loadScreens: () => void): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const container = navigator.serviceWorker

  const offerUpdate = () => {
    if (!updateReady.value) loadScreens()
    updateReady.value = true
  }
  // Every worker found is followed, so one that failed to install does not hide the next.
  const follow = (worker: ServiceWorker | null) =>
    worker?.addEventListener('statechange', () => {
      // Without an active one this is the first version, not a new one.
      if (worker.state === 'installed' && registration?.active) offerUpdate()
    })

  let controlled = container.controller !== null
  container.addEventListener('controllerchange', () => {
    if (accepted) window.location.reload()
    // Another tab accepted it: this one still runs the old version.
    else if (controlled) offerUpdate()
    controlled = true
  })

  try {
    registration = await container.register('/sw.js')
  } catch {
    // Refused, as in some private windows: the app then needs a connection to open.
    return
  }
  registration.addEventListener('updatefound', () => follow(registration!.installing))
  follow(registration.installing)
  if (registration.waiting && registration.active) offerUpdate()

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
