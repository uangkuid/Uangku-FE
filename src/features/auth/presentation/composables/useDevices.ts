import { computed, ref, shallowRef } from 'vue'
import { deviceUseCases } from '@/features/auth/di'
import { authErrorMessage, reasonOf } from '../authErrorCopy'
import type { DeviceSession } from '../../domain/model/DeviceSession'

/**
 * The signed-in devices, for as long as the sheet that shows them: like a ViewModel of one screen.
 * They are read each time the sheet opens, since other devices come and go.
 */
export function useDevices() {
  const devices = shallowRef<DeviceSession[]>([])
  const status = ref<'loading' | 'ready' | 'error'>('loading')
  /** Why the list could not be read. */
  const loadFailure = ref('')
  const signingOut = ref(false)
  /** Why the last sign-out failed; empty when it did not. */
  const failure = ref('')
  /** When the list was read, which its "2 hours ago" counts from. */
  const readAt = ref(0)

  const current = computed(() => devices.value.find((device) => device.current) ?? null)
  const others = computed(() => devices.value.filter((device) => !device.current))

  let latest = 0
  /** `quiet` keeps what is shown, also when reading it again fails. */
  async function load(quiet = false) {
    const request = ++latest
    if (!quiet) status.value = 'loading'
    try {
      const list = await deviceUseCases.list()
      if (request !== latest) return
      devices.value = list
      readAt.value = Date.now()
      status.value = 'ready'
    } catch (error) {
      if (request !== latest || quiet) return
      loadFailure.value = authErrorMessage(reasonOf(error))
      status.value = 'error'
    }
  }

  /**
   * The list is read again after a failed sign-out too: the server may have done it and only the
   * answer got lost.
   */
  async function run(signOut: () => Promise<void>, gone: (device: DeviceSession) => boolean) {
    if (signingOut.value) return false
    signingOut.value = true
    failure.value = ''
    try {
      await signOut()
      devices.value = devices.value.filter((device) => !gone(device))
      return true
    } catch (error) {
      failure.value = authErrorMessage(reasonOf(error))
      return false
    } finally {
      signingOut.value = false
      void load(true)
    }
  }

  return {
    status,
    loadFailure,
    current,
    others,
    readAt,
    signingOut,
    failure,
    load: () => load(),
    signOut: (id: string) =>
      run(
        () => deviceUseCases.signOut(id),
        (device) => device.id === id,
      ),
    signOutOthers: () =>
      run(
        () => deviceUseCases.signOutOthers(),
        (device) => !device.current,
      ),
  }
}
