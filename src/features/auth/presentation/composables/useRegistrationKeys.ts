import { computed, ref } from 'vue'
import { registrationUseCases } from '../../di'
import { authErrorMessage, reasonOf } from '../authErrorCopy'
import { registrationSecrets } from '../registrationSecrets'
import { useRegistrationStore } from '../stores/registration'

/** Making the Secret Key and account keys on this device. */
export function useRegistrationKeys() {
  const registration = useRegistrationStore()
  const busy = ref(false)
  const failure = ref('')

  const phase = computed(() => {
    if (registration.stage === 'verify') return 'done'
    return busy.value ? 'busy' : 'idle'
  })

  async function generate() {
    if (busy.value) return
    busy.value = true
    failure.value = ''
    try {
      const { secretKey } = await registrationUseCases.prepareKeys(registrationSecrets.password)
      registration.keysReady(secretKey)
    } catch (error) {
      failure.value = authErrorMessage(reasonOf(error))
    } finally {
      busy.value = false
    }
  }

  return { phase, failure, generate }
}
