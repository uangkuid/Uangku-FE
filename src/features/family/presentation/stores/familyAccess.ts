import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'

/**
 * Whether the family is open on this device. Signing in does not unlock it: the Family Secret Key
 * does. Prototype: there are no family keys in `@uangku/core-crypto` yet, so the key is not checked
 * and nothing is persisted; this holds only the flag the Home banner, the Family gate and the
 * Family Key sheet share. Replace `unlock` with a real key derivation once the backend has one.
 */
export const useFamilyAccessStore = defineStore('familyAccess', () => {
  const session = useSessionStore()
  const locked = ref(false)

  // The lock belongs to one account: another account, or none, starts without it.
  watch(
    () => session.user?.id,
    () => {
      locked.value = false
    },
    { flush: 'sync' },
  )

  function lock() {
    locked.value = true
  }

  /** Accepts any non-empty key for now. Returns whether the family opened. */
  function unlock(key: string) {
    if (!key.trim()) return false
    locked.value = false
    return true
  }

  return { locked, lock, unlock }
})
