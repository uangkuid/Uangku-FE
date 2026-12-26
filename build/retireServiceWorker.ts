import type { Plugin } from 'vite'

/**
 * A `sw.js` that takes the installed service worker back: the way to roll back
 * (docs/offline-mode-plan.md §5.1), since a server without the file leaves the installed one in
 * charge. It arrives like any new version, so it waits until the user presses Reload or closes the
 * app. Then it deletes the app's files from the device and unregisters itself; without a `fetch`
 * handler, everything comes from the server again.
 */
const RETIRED_WORKER = `self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.map((name) => caches.delete(name))))
      .then(() => self.registration.unregister()),
  )
})
`

export function retireServiceWorkerPlugin(): Plugin {
  return {
    name: 'retire-service-worker',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: RETIRED_WORKER })
    },
  }
}
