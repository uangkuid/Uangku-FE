import { computed, ref } from 'vue'

/**
 * - `offline`: the device says it has no network.
 * - `unreachable`: it has one, but the last request got no answer.
 */
export type ConnectionState = 'online' | 'offline' | 'unreachable'

const deviceOnline = ref(typeof navigator === 'undefined' || navigator.onLine !== false)
const answered = ref(true)

/**
 * Whether the backend can be reached, for the whole app. The device's own word (`navigator.onLine`)
 * is only a hint, so every request reports how it went (`http.ts`).
 */
export const connection = computed<ConnectionState>(() => {
  if (!deviceOnline.value) return 'offline'
  return answered.value ? 'online' : 'unreachable'
})

/** The backend answered, whatever it said: that settles it, also when the device claims otherwise. */
export function reportAnswer() {
  deviceOnline.value = true
  answered.value = true
}

export function reportNoAnswer() {
  answered.value = false
}

/** What the device's `online` and `offline` events say. */
export function reportDevice(online: boolean) {
  deviceOnline.value = online
}
