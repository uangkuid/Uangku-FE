import { onMounted, ref } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { downloadFile, openFile } from '@/core/platform/files'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { passkeyOfferUseCases, registrationUseCases } from '../../di'
import {
  EMERGENCY_KIT_FILE,
  loadEmergencyKitWriter,
  type EmergencyKitWriter,
} from '../emergencyKitPdf'
import { passkeyOfferRoute } from '../guards/passkeyOfferGuard'
import { registrationSecrets } from '../registrationSecrets'
import { useRegistrationStore } from '../stores/registration'
import { useUnloadWarning } from './useUnloadWarning'

/**
 * The last step. The Secret Key exists nowhere else, so the screen holds the user until the kit is
 * saved or printed; leaving then keeps the key on this device if asked, and forgets the sign-up.
 */
export function useEmergencyKit() {
  const router = useRouter()
  const registration = useRegistrationStore()
  // Copies: the store is emptied while this screen is still leaving.
  const name = registration.name
  const email = registration.email
  const secretKey = registrationSecrets.secretKey

  // Offline, a remembered key leaves only the password, and no server counts the guesses at it: the user
  // has to ask for that.
  const remember = ref(!offlineModeEnabled())
  const saved = ref(false)
  /** The user tried to leave without saving. */
  const held = ref(false)

  /** On to home, by way of the offer to add a passkey. */
  const next = passkeyOfferUseCases.isDue() ? passkeyOfferRoute() : { name: 'home' }

  let writer: EmergencyKitWriter | null = null
  onMounted(() => {
    // Loaded ahead, so that printing can open its tab right from the click.
    loadEmergencyKitWriter().then(
      (loaded) => (writer = loaded),
      () => {}, // Saving tries again and reports the failure.
    )
  })

  async function makeKit(autoPrint: boolean) {
    const write = writer ?? (await loadEmergencyKitWriter())
    const signIn = router.resolve({ name: 'login' }).href
    return write(
      {
        name,
        email,
        secretKey,
        signInUrl: new URL(signIn, window.location.origin).href,
        createdOn: new Date(),
      },
      { autoPrint },
    )
  }

  function done() {
    saved.value = true
    held.value = false
  }

  async function save() {
    downloadFile(await makeKit(false), EMERGENCY_KIT_FILE)
    done()
  }

  async function print() {
    const kit = await makeKit(true)
    if (!openFile(kit)) downloadFile(kit, EMERGENCY_KIT_FILE)
    done()
  }

  useUnloadWarning(() => !saved.value)

  onBeforeRouteLeave(async () => {
    if (!saved.value) {
      held.value = true
      return false
    }
    await registrationUseCases.finish({ email, secretKey, remember: remember.value })
    registration.reset()
    return true
  })

  return { email, secretKey, remember, offlineMode: offlineModeEnabled(), held, next, save, print }
}
