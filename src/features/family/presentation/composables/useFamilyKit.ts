import { onMounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { downloadFile, openFile } from '@/core/platform/files'
import { useUnloadWarning } from '@/features/auth/presentation/composables/useUnloadWarning'
import { FAMILY_KIT_FILE, loadFamilyKitWriter, type FamilyKitWriter } from '../familyKitPdf'
import { familySecrets } from '../familySecrets'

/**
 * The Family Kit step. The Family Secret Key exists nowhere else, so the screen holds the user until
 * the kit is saved or printed, and forgets the key once they leave.
 */
export function useFamilyKit() {
  // Copies: `familySecrets` is emptied while this screen is still leaving.
  const familyName = familySecrets.familyName
  const secretKey = familySecrets.secretKey

  const saved = ref(false)
  /** The user tried to leave without saving. */
  const held = ref(false)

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
    return write({ familyName, secretKey, createdOn: new Date() }, { autoPrint })
  }

  function done() {
    saved.value = true
    held.value = false
  }

  async function save() {
    downloadFile(await makeKit(false), FAMILY_KIT_FILE)
    done()
  }

  async function print() {
    const kit = await makeKit(true)
    if (!openFile(kit)) downloadFile(kit, FAMILY_KIT_FILE)
    done()
  }

  useUnloadWarning(() => !saved.value)

  onBeforeRouteLeave(() => {
    if (!saved.value) {
      held.value = true
      return false
    }
    familySecrets.clear()
    return true
  })

  return { familyName, secretKey, held, save, print }
}
