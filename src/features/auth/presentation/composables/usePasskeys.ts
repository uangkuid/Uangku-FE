import { computed, ref, shallowRef } from 'vue'
import { managePasskeyUseCases } from '../../di'
import type { Passkey } from '../../domain/model/Passkey'

/**
 * The account's passkeys, for as long as the sheet that shows them. They are read each time it
 * opens, since other devices add and remove them too.
 */
export function usePasskeys() {
  const passkeys = shallowRef<Passkey[]>([])
  const max = ref(0)
  const status = ref<'loading' | 'ready' | 'error'>('loading')
  /** When the list was read, which its "2 hours ago" counts from. */
  const readAt = ref(0)
  const isFull = computed(() => passkeys.value.length >= max.value)

  let latest = 0
  async function load() {
    const request = ++latest
    // Once there is a list, it stays on show while it is read again, and when that fails.
    const quiet = status.value === 'ready'
    if (!quiet) status.value = 'loading'
    try {
      const list = await managePasskeyUseCases.list()
      if (request !== latest) return
      passkeys.value = list.passkeys
      max.value = list.max
      readAt.value = Date.now()
      status.value = 'ready'
    } catch {
      if (request === latest && !quiet) status.value = 'error'
    }
  }

  /** Takes a change over before the list is read again. A read from before it no longer counts. */
  function put(passkey: Passkey) {
    latest++
    const known = passkeys.value.some(({ id }) => id === passkey.id)
    passkeys.value = known
      ? passkeys.value.map((other) => (other.id === passkey.id ? passkey : other))
      : [passkey, ...passkeys.value]
  }
  function drop(id: string) {
    latest++
    passkeys.value = passkeys.value.filter((passkey) => passkey.id !== id)
  }

  return { passkeys, max, status, readAt, isFull, load, put, drop }
}
