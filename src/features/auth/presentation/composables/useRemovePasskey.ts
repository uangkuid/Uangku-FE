import { ref, shallowRef } from 'vue'
import { managePasskeyUseCases } from '../../di'
import type { Passkey } from '../../domain/model/Passkey'
import { reasonOf } from '../authErrorCopy'
import { managePasskeyMessage } from '../passkeyCopy'
import { usePasskeyCode } from './usePasskeyCode'

/** The sheet stays while its passkey is being removed: the answer says whether it is gone. */
const removing = shallowRef(false)
export const isRemovingPasskey = () => removing.value

/** Removing a passkey with an emailed code, which is sent at once. */
export function useRemovePasskey(passkey: Passkey, onRemoved: () => void) {
  /** A code was sent, so there is one to type. */
  const asked = ref(false)
  /** The code was right as far as known, yet the passkey is still there. */
  const notRemoved = ref('')
  const emailed = usePasskeyCode(removing, () =>
    managePasskeyUseCases.requestRemoveCode(passkey.id),
  )

  /** Resolves with whether a code was sent. */
  async function send(): Promise<boolean> {
    notRemoved.value = ''
    const refusal = await emailed.send()
    // Removed from another device meanwhile.
    if (refusal?.kind === 'passkeyUnknown') onRemoved()
    else if (!refusal) asked.value = true
    return refusal === null
  }

  async function resend() {
    emailed.resent.value = await send()
  }

  async function remove() {
    const target = emailed.sent.value
    if (!target || !emailed.canSubmit.value) return
    removing.value = true
    notRemoved.value = ''
    try {
      await managePasskeyUseCases.remove(passkey.id, emailed.code.value, target.uuid)
      onRemoved()
    } catch (error) {
      const refusal = reasonOf(error)
      if (emailed.refuse(refusal)) return
      notRemoved.value =
        refusal.kind === 'unreachable'
          ? "Couldn't remove the passkey. Check your connection and try again."
          : managePasskeyMessage(refusal)
    } finally {
      removing.value = false
    }
  }

  return { ...emailed, asked, notRemoved, removing, send, resend, remove }
}
