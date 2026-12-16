import { onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { downloadFile, openFile } from '@/core/platform/files'
import { useSessionStore } from '@/core/session/sessionStore'
import { useUnloadWarning } from '@/features/auth/presentation/composables/useUnloadWarning'
import { FAMILY_KIT_FILE, loadFamilyKitWriter, type FamilyKitWriter } from '../familyKitPdf'
import { familySecrets } from '../familySecrets'

/**
 * The Family Kit step. The Family Secret Key exists nowhere else, so the screen holds the user until
 * they say the kit is stored. The page cannot tell: a download that was dispatched may never be kept,
 * and a printout may be cancelled, so handing the kit over is not enough (`confirmed` is the user's
 * word). Leaving forgets the key; a session that ends takes precedence over all of it and blanks the
 * screen, since the key must not stay readable after sign-out.
 */
export function useFamilyKit() {
  const session = useSessionStore()
  // Copies: `familySecrets` is emptied while this screen is still leaving.
  const familyName = ref(familySecrets.familyName)
  const secretKey = ref(familySecrets.secretKey)

  /** The user states that the kit is stored. */
  const confirmed = ref(false)
  /** The user tried to leave without that. */
  const held = ref(false)

  function forget() {
    familyName.value = ''
    secretKey.value = ''
    familySecrets.clear()
  }

  // Signed out, expired or locked, in this tab or another: nothing may keep the key on screen.
  watch(
    () => session.status,
    (status) => {
      if (status !== 'unlocked') forget()
    },
  )

  let writer: FamilyKitWriter | null = null
  onMounted(() => {
    // Loaded ahead, so that printing can open its tab right from the click.
    loadFamilyKitWriter().then(
      (loaded) => (writer = loaded),
      () => {}, // Saving tries again and reports the failure.
    )
  })

  async function makeKit(autoPrint: boolean) {
    const write = writer ?? (await loadFamilyKitWriter())
    // The session may have ended while the writer loaded: nothing is made without the key.
    if (session.status !== 'unlocked' || !secretKey.value)
      throw new Error('The kit is no longer available.')
    return write(
      { familyName: familyName.value, secretKey: secretKey.value, createdOn: new Date() },
      { autoPrint },
    )
  }

  async function save() {
    downloadFile(await makeKit(false), FAMILY_KIT_FILE)
  }

  async function print() {
    const kit = await makeKit(true)
    if (!openFile(kit)) downloadFile(kit, FAMILY_KIT_FILE)
  }

  useUnloadWarning(() => session.status === 'unlocked' && !confirmed.value)

  onBeforeRouteLeave(() => {
    // The session ended: the way to the login screen is never held back.
    if (session.status !== 'unlocked') {
      forget()
      return true
    }
    if (!confirmed.value) {
      held.value = true
      return false
    }
    familySecrets.clear()
    return true
  })

  return { familyName, secretKey, confirmed, held, save, print }
}
