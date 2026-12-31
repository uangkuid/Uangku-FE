import { computed, ref, shallowRef, watch } from 'vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases, passwordUseCases } from '@/features/auth/di'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'
import { useEmailedCode } from './useEmailedCode'

/**
 * The Secret Key is being changed, so its sheet stays: the code works once, and the answer is the
 * only word of which key works now.
 */
const changing = shallowRef(false)
export const isChangingSecretKey = () => changing.value

/**
 * The three steps of Change Secret Key: the current password, the new key to save, the emailed code.
 * The new key is made once per sheet, so going back never replaces one the user has already saved.
 */
export function useChangeSecretKey() {
  const session = useSessionStore()
  const step = ref<1 | 2 | 3>(1)
  const password = ref('')
  /** The current one, typed only when this tab was unlocked with a passkey, which does not use it. */
  const secretKey = ref('')
  const needsSecretKey = authUseCases.secretKey() === null
  const secretKeyError = ref('')
  const checking = ref(false)
  const wrongPassword = ref(false)
  const newSecretKey = ref('')
  const saved = ref(false)
  /** The password that was checked, and what proves it to the server. */
  let checked: { password: string; proof: string } | null = null
  const {
    code,
    sent,
    sending,
    resent,
    wrongCode,
    failure,
    busy: codeBusy,
    stands,
    send,
    resend,
    refuse,
  } = useEmailedCode(changing, () => passwordUseCases.requestCode())

  const busy = computed(() => codeBusy.value || checking.value)

  const canContinue = computed(() => {
    if (busy.value) return false
    if (step.value === 1) {
      if (password.value === '' || wrongPassword.value) return false
      return !needsSecretKey || (secretKey.value.trim() !== '' && !secretKeyError.value)
    }
    if (step.value === 2) return saved.value
    return sent.value !== null && code.value.length === PIN_LENGTH
  })

  watch([password, secretKey], () => {
    wrongPassword.value = false
    secretKeyError.value = ''
    failure.value = ''
  })

  async function check() {
    checking.value = true
    const credentials = () => `${password.value}\n${secretKey.value}`
    const typed = credentials()
    const typedPassword = password.value
    try {
      const proof = await passwordUseCases.check(
        typedPassword,
        needsSecretKey ? secretKey.value : null,
      )
      // An earlier change had been made: signing out follows, which closes this sheet.
      if (proof === null) return
      if (!newSecretKey.value) newSecretKey.value = await passwordUseCases.createSecretKey()
      // Edited meanwhile: what is typed now is checked first.
      if (typed !== credentials()) return
      checked = { password: typedPassword, proof }
      step.value = 2
    } catch (error) {
      const reason = reasonOf(error)
      if (typed !== credentials()) return
      if (reason.kind === 'wrongPassword') wrongPassword.value = true
      else if (reason.kind === 'invalidSecretKey') secretKeyError.value = authErrorMessage(reason)
      else failure.value = authErrorMessage(reason)
    } finally {
      checking.value = false
    }
  }

  async function change() {
    const target = sent.value
    if (!target || !checked) return
    changing.value = true
    try {
      // Signing out follows, which closes this sheet.
      await passwordUseCases.changeSecretKey({
        currentProof: checked.proof,
        password: checked.password,
        secretKey: needsSecretKey ? secretKey.value : null,
        newSecretKey: newSecretKey.value,
        code: code.value,
        uuid: target.uuid,
      })
    } catch (error) {
      const reason = reasonOf(error)
      // A session the server ended during the request has closed this sheet: the login screen says it.
      if (reason.kind === 'changeUnconfirmed') session.explain(authErrorMessage(reason))
      refuse(reason)
    } finally {
      changing.value = false
    }
  }

  async function next() {
    if (!canContinue.value) return
    failure.value = ''
    if (step.value === 1) await check()
    else if (step.value === 2) {
      // The box can be unticked while the code is sent, so it is checked again after it.
      if ((stands() || (await send())) && canContinue.value) step.value = 3
    } else await change()
  }

  function back() {
    if (busy.value || step.value === 1) return
    failure.value = ''
    step.value = step.value === 3 ? 2 : 1
  }

  return {
    step,
    password,
    secretKey,
    needsSecretKey,
    secretKeyError,
    newSecretKey,
    saved,
    code,
    sent,
    checking,
    sending,
    changing,
    resent,
    wrongPassword,
    wrongCode,
    failure,
    busy,
    canContinue,
    next,
    back,
    resend,
  }
}
