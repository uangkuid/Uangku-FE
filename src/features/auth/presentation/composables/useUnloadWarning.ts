import { onMounted, onUnmounted } from 'vue'

/** While `active`, the browser asks before a reload or a closed tab throws away this screen. */
export function useUnloadWarning(active: () => boolean) {
  function warn(event: BeforeUnloadEvent) {
    if (active()) event.preventDefault()
  }
  onMounted(() => window.addEventListener('beforeunload', warn))
  onUnmounted(() => window.removeEventListener('beforeunload', warn))
}
