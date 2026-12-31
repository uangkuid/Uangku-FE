import { computed, ref, watch } from 'vue'
import { authUseCases, managePasskeyUseCases } from '../../di'
import type { Passkey } from '../../domain/model/Passkey'
import { isSecretKey, normalizeSecretKey } from '../../domain/secretKey'
import { authErrorMessage, reasonOf } from '../authErrorCopy'
import { usePasskeyCreation } from './usePasskeyCreation'

/**
 * Adding a passkey: the password, the emailed code, then the system's dialog. The password, its proof
 * and the Secret Key live here only, until the sheet closes.
 */
export function useAddPasskey(onAdded: (passkey: Passkey) => void) {
  const password = ref('')
  const secretKey = ref('')
  /** Unlocked with a passkey, which does not use the Secret Key. */
  const needsSecretKey = authUseCases.secretKey() === null
  const passwordError = ref('')
  const secretKeyError = ref('')
  const checking = ref(false)
  let proof = ''

  const creation = usePasskeyCreation(() => managePasskeyUseCases.requestAddCode(proof), onAdded)
  const { stage, sent, failure, closed } = creation

  const busy = computed(() => creation.busy.value || checking.value)
  const canContinue = computed(() => {
    if (stage.value === 'code') return creation.canSubmit.value
    if (busy.value || !password.value || passwordError.value) return false
    return !needsSecretKey || (secretKey.value.trim() !== '' && !secretKeyError.value)
  })

  watch([password, secretKey], () => {
    passwordError.value = ''
    secretKeyError.value = ''
    failure.value = ''
    // What was proved is no longer what is typed.
    proof = ''
  })

  async function checkPassword() {
    if (needsSecretKey && !isSecretKey(normalizeSecretKey(secretKey.value))) {
      secretKeyError.value = authErrorMessage({ kind: 'invalidSecretKey' })
      return
    }
    if (proof && creation.stands()) {
      stage.value = 'code'
      return
    }
    checking.value = true
    failure.value = ''
    try {
      const credentials = () => `${password.value}\n${secretKey.value}`
      const typed = credentials()
      const proved = await managePasskeyUseCases.prove(
        password.value,
        needsSecretKey ? secretKey.value : null,
      )
      // Edited meanwhile: the button is there for what is typed now.
      if (closed.value || typed !== credentials()) return
      proof = proved
      // The server checks the proof before it sends anything.
      const refusal = await creation.send()
      if (!sent.value || refusal) {
        proof = ''
        if (refusal?.kind === 'wrongPassword') {
          failure.value = ''
          // It is about what was sent, not about what was typed since.
          if (typed === credentials()) {
            passwordError.value = needsSecretKey
              ? 'Password or Secret Key is incorrect.'
              : 'Password is incorrect.'
          }
        }
        return
      }
      if (proof) stage.value = 'code'
    } catch (error) {
      failure.value = authErrorMessage(reasonOf(error))
    } finally {
      checking.value = false
    }
  }

  async function next() {
    if (!canContinue.value) return
    if (stage.value === 'start') await checkPassword()
    else if (stage.value === 'code') await creation.checkCode()
  }

  function back() {
    if (busy.value || stage.value !== 'code') return
    failure.value = ''
    stage.value = 'start'
  }

  return {
    ...creation,
    password,
    secretKey,
    needsSecretKey,
    passwordError,
    secretKeyError,
    checking,
    busy,
    canContinue,
    next,
    back,
  }
}
