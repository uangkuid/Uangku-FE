import { computed, ref, shallowRef, type Ref } from 'vue'
import { managePasskeyUseCases } from '../../di'
import type { Passkey } from '../../domain/model/Passkey'
import { reasonOf } from '../authErrorCopy'
import { managePasskeyMessage, passkeyNameError } from '../passkeyCopy'

/** The sheet stays while a name is being saved, to say so if that fails. */
const saving = shallowRef(false)
export const isRenamingPasskey = () => saving.value

/** Naming a passkey, right after it was added or later. */
export function useRenamePasskey(
  passkey: Readonly<Ref<Passkey | null>>,
  onRenamed: (passkey: Passkey) => void,
) {
  const name = ref(passkey.value?.name ?? '')
  const nameError = computed(() => passkeyNameError(name.value))
  const failure = ref('')
  /** A save that failed may have been made all the same, so then even the old name is sent. */
  let unsure = false

  /** Whether the passkey has the name now. */
  async function save(): Promise<boolean> {
    const target = passkey.value
    if (!target || saving.value || nameError.value) return false
    const wanted = name.value.trim()
    if (wanted === target.name && !unsure) return true
    saving.value = true
    failure.value = ''
    try {
      onRenamed(await managePasskeyUseCases.rename(target.id, wanted))
      return true
    } catch (error) {
      unsure = true
      failure.value = managePasskeyMessage(reasonOf(error))
      return false
    } finally {
      saving.value = false
    }
  }

  return { name, nameError, saving, failure, save }
}
