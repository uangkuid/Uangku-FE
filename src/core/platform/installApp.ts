import { shallowRef } from 'vue'

/** Chromium's event, which TypeScript's DOM types lack. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>
}

/** What the browser offers to install the app with, until it was used. */
const offer = shallowRef<InstallPromptEvent | null>(null)

/** Listens for that offer, which comes once and early: call it before the app is mounted. */
export function watchInstallOffer() {
  window.addEventListener('beforeinstallprompt', (event) => {
    // The app asks instead, where it can say why.
    event.preventDefault()
    offer.value = event as InstallPromptEvent
  })
  window.addEventListener('appinstalled', () => (offer.value = null))
}

/**
 * How this browser can put the app on the home screen: `prompt` with `installApp`, `share` by hand from
 * the Share menu of an iPhone or iPad, or null when it is installed or there is no telling.
 */
export function installWay(): 'prompt' | 'share' | null {
  const { userAgent, maxTouchPoints } = navigator
  const standalone =
    (navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches
  if (standalone) return null
  if (offer.value) return 'prompt'
  // An iPad says it is a Mac, but no Mac has a touch screen.
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Mac/.test(userAgent) && maxTouchPoints > 1)
  return ios ? 'share' : null
}

/** Shows the browser's own question. It can be asked only once. */
export async function installApp(): Promise<void> {
  const event = offer.value
  offer.value = null
  await event?.prompt().catch(() => undefined)
}
