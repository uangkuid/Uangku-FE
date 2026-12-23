import { onScopeDispose, ref } from 'vue'

const MINUTE = 60_000

/** The device's time, to the minute: a screen left open follows it into the next day or month. */
export function useClock() {
  const now = ref(new Date())
  const tick = () => (now.value = new Date())
  const timer = setInterval(tick, MINUTE)
  // Timers may sleep along with a hidden tab or the device.
  document.addEventListener('visibilitychange', tick)
  onScopeDispose(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', tick)
  })
  return now
}
